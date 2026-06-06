const mongoose = require('mongoose');
const { PersonnelLocation, User, Zone, Alert } = require('../models');
const { generateAlertId, pointInPolygon, calculateDistance } = require('../utils/helpers');
const notificationService = require('./notificationService');
const { getWebSocket } = require('../sockets/websocket');
const logger = require('../utils/logger');

const STATIONARY_TIMEOUT = process.env.ALERT_STATIONARY_TIMEOUT || 600000;

class PersonnelLocationService {
  async updateLocation(userId, locationData) {
    const { longitude, latitude, accuracy, source = 'gps', speed, bearing, altitude, batteryLevel } = locationData;

    const user = await User.findById(userId);
    if (!user || user.status !== 'active') {
      throw new Error('User not found or not active');
    }

    const location = {
      type: 'Point',
      coordinates: [longitude, latitude]
    };

    const previousLocation = await PersonnelLocation.findOne({ userId })
      .sort({ timestamp: -1 })
      .limit(1);

    const zone = await this.determineZone(longitude, latitude);
    const { isInHighRiskZone, highRiskZoneId, isAuthorized } = await this.checkZoneAuthorization(user, zone);

    const isStationary = this.checkStationary(previousLocation, location, previousLocation ? previousLocation.timestamp : null);
    const stationarySince = this.determineStationarySince(previousLocation, isStationary);

    let alertStatus = 'normal';
    let alert = null;

    if (isInHighRiskZone && !isAuthorized) {
      alertStatus = 'unauthorized_zone';
      alert = await this.createUnauthorizedZoneAlert(user, zone, location);
    } else if (isStationary && stationarySince && (Date.now() - stationarySince.getTime()) >= STATIONARY_TIMEOUT) {
      alertStatus = 'stationary_timeout';
      if (!previousLocation || previousLocation.alertStatus !== 'stationary_timeout') {
        alert = await this.createStationaryTimeoutAlert(user, location, stationarySince);
      }
    }

    const personnelLocation = new PersonnelLocation({
      userId,
      location,
      zone: zone ? zone.name : null,
      accuracy,
      timestamp: new Date(),
      source,
      isInHighRiskZone,
      highRiskZoneId,
      isAuthorized,
      speed,
      bearing,
      altitude,
      batteryLevel,
      deviceStatus: batteryLevel < 20 ? 'low_battery' : 'active',
      isStationary,
      stationarySince,
      alertStatus
    });

    await personnelLocation.save();

    user.location = location;
    user.lastLocationUpdate = new Date();
    user.isStationary = isStationary;
    user.stationarySince = stationarySince;
    await user.save();

    if (alert) {
      await this.notifyNearbyPersonnel(location, user, alert);

      const ws = getWebSocket();
      ws.sendPersonnelAlert({
        userId,
        user,
        location,
        alertStatus,
        alert,
        timestamp: new Date().toISOString()
      });
    }

    return { personnelLocation, alert };
  }

  async determineZone(longitude, latitude) {
    const zones = await Zone.find({ status: 'active' });
    
    for (const zone of zones) {
      if (zone.boundary && zone.boundary.coordinates) {
        const polygon = zone.boundary.coordinates[0];
        if (pointInPolygon([longitude, latitude], polygon)) {
          return zone;
        }
      }
    }
    
    return null;
  }

  async checkZoneAuthorization(user, zone) {
    if (!zone) {
      return { isInHighRiskZone: false, highRiskZoneId: null, isAuthorized: true };
    }

    const isHighRisk = zone.type === 'high_risk' || zone.type === 'restricted';
    let isAuthorized = true;

    if (isHighRisk) {
      if (zone.authorizedRoles && zone.authorizedRoles.length > 0) {
        isAuthorized = zone.authorizedRoles.includes(user.role);
      }
      
      if (isAuthorized && zone.authorizedPersonnel && zone.authorizedPersonnel.length > 0) {
        isAuthorized = zone.authorizedPersonnel.some(
          authorizedId => authorizedId.toString() === user._id.toString()
        );
      }
    }

    return {
      isInHighRisk: isHighRisk,
      isInHighRiskZone: isHighRisk,
      highRiskZoneId: isHighRisk ? zone._id : null,
      isAuthorized
    };
  }

  checkStationary(previousLocation, newLocation, previousTimestamp) {
    if (!previousLocation || !previousLocation.location) {
      return false;
    }

    const distance = calculateDistance(
      previousLocation.location.coordinates,
      newLocation.coordinates
    );

    const timeDiff = previousTimestamp ? Date.now() - previousTimestamp.getTime() : 0;

    return distance < 5 && timeDiff > 60000;
  }

  determineStationarySince(previousLocation, isStationary) {
    if (!isStationary) {
      return null;
    }

    if (previousLocation && previousLocation.isStationary && previousLocation.stationarySince) {
      return previousLocation.stationarySince;
    }

    return new Date();
  }

  async createUnauthorizedZoneAlert(user, zone, location) {
    const alert = new Alert({
      alertId: generateAlertId(),
      type: 'personnel',
      level: 'orange',
      title: `人员进入未授权高风险区域`,
      description: `${user.realName} (${user.role}) 进入了未授权的高风险区域: ${zone.name}`,
      personnelId: user._id,
      location: {
        type: 'Point',
        coordinates: location.coordinates,
        zone: zone.name
      },
      status: 'pending',
      notifiedUsers: []
    });

    await alert.save();
    logger.warn(`Unauthorized zone alert ${alert.alertId} for user ${user._id}`);

    const safetyManagers = await User.find({
      role: { $in: ['safety_manager', 'admin'] },
      status: 'active'
    }).select('_id');

    const recipientIds = safetyManagers.map(u => u._id);
    await notificationService.sendPersonnelAlertNotification({
      ...alert.toObject(),
      userId: user._id,
      alertStatus: 'unauthorized_zone',
      description: alert.description
    }, recipientIds);

    alert.notifiedUsers = recipientIds;
    await alert.save();

    return alert;
  }

  async createStationaryTimeoutAlert(user, location, stationarySince) {
    const duration = Math.floor((Date.now() - stationarySince.getTime()) / 60000);

    const alert = new Alert({
      alertId: generateAlertId(),
      type: 'personnel',
      level: 'yellow',
      title: `人员静止超时告警`,
      description: `${user.realName} 在同一位置已静止超过 ${duration} 分钟，可能发生意外`,
      personnelId: user._id,
      location: {
        type: 'Point',
        coordinates: location.coordinates
      },
      status: 'pending',
      notifiedUsers: []
    });

    await alert.save();
    logger.warn(`Stationary timeout alert ${alert.alertId} for user ${user._id}`);

    const safetyManagers = await User.find({
      role: { $in: ['safety_manager', 'admin'] },
      status: 'active'
    }).select('_id');

    const recipientIds = safetyManagers.map(u => u._id);
    await notificationService.sendPersonnelAlertNotification({
      ...alert.toObject(),
      userId: user._id,
      alertStatus: 'stationary_timeout',
      description: alert.description
    }, recipientIds);

    alert.notifiedUsers = recipientIds;
    await alert.save();

    return alert;
  }

  async notifyNearbyPersonnel(location, atRiskUser, alert) {
    const nearbyUsers = await User.find({
      _id: { $ne: atRiskUser._id },
      status: 'active',
      'location.coordinates': { $exists: true }
    }).select('_id realName location role');

    const recipients = [];
    for (const user of nearbyUsers) {
      if (user.location && user.location.coordinates) {
        const distance = calculateDistance(location.coordinates, user.location.coordinates);
        if (distance < 1000) {
          recipients.push(user._id);

          if (alert.level === 'red' || alert.type === 'personnel') {
            await notificationService.createNotification({
              type: 'personnel',
              priority: 'high',
              title: '紧急疏散通知',
              content: `附近人员${atRiskUser.realName}发生安全告警，请立即疏散至安全区域`,
              relatedId: alert._id,
              relatedType: 'Alert',
              recipients: [user._id],
              channels: ['websocket', 'push'],
              actionRequired: true,
              location
            });
          }
        }
      }
    }

    logger.info(`Evacuation notification sent to ${recipients.length} nearby personnel`);
    return recipients;
  }

  async triggerSOS(userId, sosData) {
    const user = await User.findById(userId);
    if (!user) {
      throw new Error('User not found');
    }

    const { reason, location } = sosData;

    const latestLocation = await PersonnelLocation.findOne({ userId })
      .sort({ timestamp: -1 })
      .limit(1);

    const currentLocation = location || (latestLocation ? latestLocation.location : null);

    const alert = new Alert({
      alertId: generateAlertId(),
      type: 'personnel',
      level: 'red',
      title: `SOS紧急呼救`,
      description: `${user.realName} 发出SOS紧急呼救${reason ? ': ' + reason : ''}`,
      personnelId: user._id,
      location: currentLocation ? {
        type: 'Point',
        coordinates: currentLocation.coordinates
      } : undefined,
      status: 'pending',
      notifiedUsers: []
    });

    await alert.save();
    logger.error(`SOS alert ${alert.alertId} from user ${user._id}`);

    const latestLoc = new PersonnelLocation({
      userId,
      location: currentLocation,
      timestamp: new Date(),
      alertStatus: 'sos',
      sos: {
        active: true,
        triggeredAt: new Date(),
        reason
      }
    });
    await latestLoc.save();

    const safetyManagers = await User.find({
      role: { $in: ['safety_manager', 'admin', 'dispatcher'] },
      status: 'active'
    }).select('_id');

    const recipientIds = safetyManagers.map(u => u._id);
    await notificationService.sendPersonnelAlertNotification({
      ...alert.toObject(),
      userId: user._id,
      alertStatus: 'sos',
      description: alert.description
    }, recipientIds);

    alert.notifiedUsers = recipientIds;
    await alert.save();

    await this.notifyNearbyPersonnel(currentLocation, user, alert);

    const ws = getWebSocket();
    ws.sendPersonnelAlert({
      userId,
      user,
      location: currentLocation,
      alertStatus: 'sos',
      alert,
      sos: { reason, triggeredAt: new Date() },
      timestamp: new Date().toISOString()
    });

    return { alert, latestLocation };
  }

  async cancelSOS(userId, cancelledBy, reason) {
    const latestLocation = await PersonnelLocation.findOne({
      userId,
      'sos.active': true
    }).sort({ timestamp: -1 });

    if (latestLocation) {
      latestLocation.sos.active = false;
      await latestLocation.save();
    }

    const activeAlert = await Alert.findOne({
      personnelId: userId,
      type: 'personnel',
      level: 'red',
      status: { $in: ['pending', 'acknowledged', 'processing'] }
    }).sort({ createdAt: -1 });

    if (activeAlert) {
      activeAlert.status = 'resolved';
      activeAlert.resolvedBy = cancelledBy;
      activeAlert.resolvedAt = new Date();
      activeAlert.resolution = reason || 'SOS呼叫已取消';
      await activeAlert.save();

      const ws = getWebSocket();
      ws.sendAlert(activeAlert, null);
    }

    return { cancelled: true, alert: activeAlert };
  }

  async getPersonnelTrajectory(userId, startTime, endTime) {
    const query = { userId };
    
    if (startTime) query.timestamp = { $gte: new Date(startTime) };
    if (endTime) query.timestamp = { ...query.timestamp, $lte: new Date(endTime) };

    const locations = await PersonnelLocation.find(query)
      .sort({ timestamp: 1 })
      .limit(10000);

    const trajectory = locations.map(loc => ({
      longitude: loc.location.coordinates[0],
      latitude: loc.location.coordinates[1],
      timestamp: loc.timestamp,
      speed: loc.speed,
      bearing: loc.bearing,
      accuracy: loc.accuracy,
      alertStatus: loc.alertStatus,
      zone: loc.zone
    }));

    const stats = await this.calculateTrajectoryStats(locations);

    return {
      trajectory,
      stats,
      totalPoints: locations.length
    };
  }

  async calculateTrajectoryStats(locations) {
    if (locations.length < 2) {
      return { totalDistance: 0, avgSpeed: 0, duration: 0 };
    }

    let totalDistance = 0;
    let totalSpeed = 0;
    let speedCount = 0;

    for (let i = 1; i < locations.length; i++) {
      const dist = calculateDistance(
        locations[i - 1].location.coordinates,
        locations[i].location.coordinates
      );
      totalDistance += dist;

      if (locations[i].speed !== undefined) {
        totalSpeed += locations[i].speed;
        speedCount++;
      }
    }

    const duration = locations[locations.length - 1].timestamp - locations[0].timestamp;

    return {
      totalDistance: Math.round(totalDistance),
      avgSpeed: speedCount > 0 ? Math.round(totalSpeed / speedCount) : 0,
      duration: Math.round(duration / 1000),
      startTime: locations[0].timestamp,
      endTime: locations[locations.length - 1].timestamp
    };
  }

  async getAllPersonnelLocations(zone, role, includeInactive = false) {
    const query = {};
    if (!includeInactive) {
      query.status = 'active';
    }
    if (role) {
      query.role = role;
    }

    const users = await User.find(query)
      .select('realName role phone department zone location lastLocationUpdate isStationary stationarySince status')
      .sort({ role: 1, realName: 1 });

    const result = users.map(user => {
      const locationData = {
        userId: user._id,
        realName: user.realName,
        role: user.role,
        phone: user.phone,
        department: user.department,
        zone: user.zone,
        status: user.status,
        location: user.location,
        lastLocationUpdate: user.lastLocationUpdate,
        isStationary: user.isStationary,
        stationarySince: user.stationarySince
      };

      if (user.stationarySince) {
        const duration = Date.now() - user.stationarySince.getTime();
        locationData.stationaryDuration = Math.floor(duration / 60000);
      }

      if (zone && user.location && user.location.coordinates) {
        const userZone = this.determineZone(
          user.location.coordinates[0],
          user.location.coordinates[1]
        );
        if (!userZone || userZone.name !== zone) {
          return null;
        }
      }

      return locationData;
    }).filter(Boolean);

    return result;
  }

  async getPersonnelAlerts(userId, options = {}) {
    const { page = 1, limit = 20, status, startDate, endDate } = options;
    const query = {
      type: 'personnel'
    };

    if (userId) query.personnelId = userId;
    if (status) query.status = status;
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const alerts = await Alert.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('personnelId', 'realName role phone')
      .populate('acknowledgedBy resolvedBy', 'realName role');

    const total = await Alert.countDocuments(query);

    return {
      alerts,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    };
  }

  async checkStationaryPersonnel() {
    const stationaryUsers = await User.find({
      status: 'active',
      isStationary: true,
      stationarySince: { $exists: true }
    });

    const alerts = [];
    for (const user of stationaryUsers) {
      if (user.stationarySince) {
        const duration = Date.now() - user.stationarySince.getTime();
        if (duration >= STATIONARY_TIMEOUT) {
          const latestLocation = await PersonnelLocation.findOne({ userId: user._id })
            .sort({ timestamp: -1 });

          if (latestLocation && latestLocation.alertStatus !== 'stationary_timeout') {
            const alert = await this.createStationaryTimeoutAlert(
              user,
              latestLocation.location,
              user.stationarySince
            );
            alerts.push(alert);

            const ws = getWebSocket();
            ws.sendPersonnelAlert({
              userId: user._id,
              user,
              location: latestLocation.location,
              alertStatus: 'stationary_timeout',
              alert,
              timestamp: new Date().toISOString()
            });
          }
        }
      }
    }

    logger.info(`Stationary personnel check completed, ${alerts.length} alerts generated`);
    return alerts;
  }

  async getZoneOccupancy() {
    const zones = await Zone.find({ status: 'active' });
    const result = [];

    for (const zone of zones) {
      const activeUsers = await User.find({
        status: 'active',
        'location.coordinates': { $exists: true }
      });

      let occupancy = 0;
      for (const user of activeUsers) {
        if (user.location && user.location.coordinates) {
          const isInZone = pointInPolygon(
            user.location.coordinates,
            zone.boundary.coordinates[0]
          );
          if (isInZone) occupancy++;
        }
      }

      result.push({
        zoneId: zone.zoneId,
        name: zone.name,
        type: zone.type,
        riskLevel: zone.riskLevel,
        currentOccupancy: occupancy,
        maxOccupancy: zone.maxOccupancy,
        occupancyRate: zone.maxOccupancy ? (occupancy / zone.maxOccupancy * 100).toFixed(1) : null,
        isOvercrowded: zone.maxOccupancy && occupancy > zone.maxOccupancy
      });
    }

    return result;
  }
}

module.exports = new PersonnelLocationService();
