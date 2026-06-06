const mongoose = require('mongoose');
const { Vehicle, VehicleReservation, User } = require('../models');
const { generateReservationId } = require('../utils/helpers');
const notificationService = require('./notificationService');
const { getWebSocket } = require('../sockets/websocket');
const logger = require('../utils/logger');

class VehicleService {
  async createReservation(reservationData, applicantId) {
    const {
      plateNumber, vehicleType, transportMaterial, materialDangerLevel,
      unNumber, driverName, driverPhone, purpose, entryZone,
      plannedEntryTime, plannedExitTime, cargoQuantity,
      emergencyContact, safetyMeasures, documents
    } = reservationData;

    let vehicle = await Vehicle.findOne({ plateNumber });
    
    if (!vehicle) {
      vehicle = new Vehicle({
        plateNumber,
        vehicleType,
        transportMaterial,
        materialDangerLevel,
        unNumber,
        driverName,
        driverPhone
      });
      await vehicle.save();
      logger.info(`New vehicle registered: ${plateNumber}`);
    } else {
      vehicle.driverName = driverName || vehicle.driverName;
      vehicle.driverPhone = driverPhone || vehicle.driverPhone;
      vehicle.transportMaterial = transportMaterial || vehicle.transportMaterial;
      vehicle.materialDangerLevel = materialDangerLevel || vehicle.materialDangerLevel;
      await vehicle.save();
    }

    if (vehicle.restricted) {
      throw new Error('该车辆已被限制入园，请联系管理员');
    }

    const complianceCheck = this.checkCompliance(vehicle, reservationData);

    const reservation = new VehicleReservation({
      reservationId: generateReservationId(),
      vehicleId: vehicle._id,
      plateNumber,
      applicant: applicantId ? { name: '', phone: '', company: '' } : undefined,
      driverName,
      driverPhone,
      vehicleType,
      transportMaterial,
      materialDangerLevel,
      unNumber,
      purpose,
      entryZone,
      plannedEntryTime: new Date(plannedEntryTime),
      plannedExitTime: new Date(plannedExitTime),
      cargoQuantity,
      emergencyContact,
      safetyMeasures: safetyMeasures || [],
      documents: documents || [],
      status: complianceCheck.passed ? 'pending' : 'rejected',
      complianceCheck
    });

    await reservation.save();

    if (!complianceCheck.passed) {
      reservation.rejectionReason = complianceCheck.issues.join('; ');
      await reservation.save();
      logger.warn(`Vehicle reservation rejected: ${plateNumber} - ${reservation.rejectionReason}`);
      
      if (applicantId) {
        await notificationService.createNotification({
          type: 'vehicle',
          priority: 'medium',
          title: '入园申请被拒绝',
          content: `车辆 ${plateNumber} 的入园申请被拒绝: ${reservation.rejectionReason}`,
          relatedId: reservation._id,
          relatedType: 'VehicleReservation',
          recipients: [applicantId],
          channels: ['websocket', 'push']
        });
      }
      
      return { reservation, vehicle, approved: false };
    }

    const guards = await User.find({
      role: 'guard',
      status: 'active'
    }).select('_id');

    if (guards.length > 0) {
      await notificationService.createNotification({
        type: 'vehicle',
        priority: 'medium',
        title: '新的入园审批申请',
        content: `车辆 ${plateNumber} 申请入园，请审批`,
        relatedId: reservation._id,
        relatedType: 'VehicleReservation',
        recipients: guards.map(g => g._id),
        channels: ['websocket', 'push'],
        actionRequired: true
      });
    }

    logger.info(`Vehicle reservation created: ${reservation.reservationId} for ${plateNumber}`);
    return { reservation, vehicle, approved: true };
  }

  checkCompliance(vehicle, reservationData) {
    const issues = [];
    const now = new Date();

    if (vehicle.violationCount >= 3 && !vehicle.restricted) {
      vehicle.restricted = true;
      vehicle.restrictionReason = '违规次数过多';
      vehicle.restrictionEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      issues.push('车辆违规次数过多，已被限制入园');
    }

    if (vehicle.insuranceExpiry && vehicle.insuranceExpiry < now) {
      issues.push('车辆保险已过期');
    }

    if (vehicle.inspectionExpiry && vehicle.inspectionExpiry < now) {
      issues.push('车辆年检已过期');
    }

    if (reservationData.materialDangerLevel === 'extreme' || reservationData.materialDangerLevel === 'high') {
      if (!vehicle.permitExpiry || vehicle.permitExpiry < now) {
        issues.push('危险货物运输许可证已过期或不存在');
      }
      if (!reservationData.unNumber) {
        issues.push('危险货物缺少UN编号');
      }
      if (!reservationData.safetyMeasures || reservationData.safetyMeasures.length < 2) {
        issues.push('高危货物运输缺少必要的安全措施');
      }
    }

    if (reservationData.vehicleType === 'tanker' && !vehicle.hazardousTransportPermit) {
      issues.push('罐车缺少危险货物运输许可证');
    }

    if (!reservationData.emergencyContact || !reservationData.emergencyContact.phone) {
      issues.push('缺少紧急联系人信息');
    }

    return {
      passed: issues.length === 0,
      issues,
      checkedAt: now
    };
  }

  async approveReservation(reservationId, approverId, comments) {
    const reservation = await VehicleReservation.findOne({ reservationId });
    if (!reservation) {
      throw new Error('Reservation not found');
    }

    if (reservation.status !== 'pending') {
      throw new Error('Reservation is not in pending status');
    }

    reservation.status = 'approved';
    reservation.approvedBy = approverId;
    reservation.approvedAt = new Date();
    reservation.approvalComments = comments;
    await reservation.save();

    logger.info(`Reservation ${reservationId} approved`);

    return reservation;
  }

  async rejectReservation(reservationId, approverId, reason) {
    const reservation = await VehicleReservation.findOne({ reservationId });
    if (!reservation) {
      throw new Error('Reservation not found');
    }

    if (reservation.status !== 'pending') {
      throw new Error('Reservation is not in pending status');
    }

    reservation.status = 'rejected';
    reservation.rejectedBy = approverId;
    reservation.rejectedAt = new Date();
    reservation.rejectionReason = reason;
    await reservation.save();

    logger.info(`Reservation ${reservationId} rejected: ${reason}`);

    return reservation;
  }

  async checkIn(reservationId, guardId, checkInData = {}) {
    const reservation = await VehicleReservation.findOne({ reservationId })
      .populate('vehicleId');
    
    if (!reservation) {
      throw new Error('Reservation not found');
    }

    if (reservation.status !== 'approved') {
      throw new Error('Reservation is not approved');
    }

    const vehicle = reservation.vehicleId;
    if (vehicle.status !== 'active') {
      throw new Error('Vehicle is not active');
    }

    if (vehicle.restricted) {
      throw new Error('Vehicle is restricted from entering');
    }

    reservation.status = 'completed';
    reservation.actualEntryTime = new Date();
    reservation.checkInBy = guardId;

    vehicle.isInPark = true;
    vehicle.entryTime = new Date();
    vehicle.approvedZone = reservation.entryZone;
    if (checkInData.speed !== undefined) {
      vehicle.speed = checkInData.speed;
    }

    await reservation.save();
    await vehicle.save();

    logger.info(`Vehicle ${vehicle.plateNumber} checked in at ${reservation.actualEntryTime}`);

    return { reservation, vehicle };
  }

  async checkOut(plateNumber, guardId, checkOutData = {}) {
    const vehicle = await Vehicle.findOne({ plateNumber });
    if (!vehicle) {
      throw new Error('Vehicle not found');
    }

    if (!vehicle.isInPark) {
      throw new Error('Vehicle is not in the park');
    }

    const activeReservation = await VehicleReservation.findOne({
      vehicleId: vehicle._id,
      status: 'completed',
      actualEntryTime: { $exists: true },
      actualExitTime: { $exists: false }
    }).sort({ actualEntryTime: -1 });

    if (activeReservation) {
      activeReservation.actualExitTime = new Date();
      activeReservation.checkOutBy = guardId;
      await activeReservation.save();

      vehicle.entryRecords.push({
        entryTime: activeReservation.actualEntryTime,
        exitTime: activeReservation.actualExitTime,
        purpose: activeReservation.purpose,
        approvedBy: guardId,
        zone: activeReservation.entryZone
      });
    }

    vehicle.isInPark = false;
    vehicle.exitTime = new Date();
    vehicle.speed = 0;
    vehicle.approvedZone = null;

    if (checkOutData.violations) {
      for (const violation of checkOutData.violations) {
        await this.recordViolation(vehicle._id, violation);
      }
    }

    await vehicle.save();

    logger.info(`Vehicle ${plateNumber} checked out at ${vehicle.exitTime}`);

    return { vehicle, reservation: activeReservation };
  }

  async recordViolation(vehicleId, violationData) {
    const vehicle = await Vehicle.findById(vehicleId);
    if (!vehicle) {
      throw new Error('Vehicle not found');
    }

    const { type, description, speed, location } = violationData;

    const activeReservation = await VehicleReservation.findOne({
      vehicleId,
      status: 'completed',
      actualEntryTime: { $exists: true },
      actualExitTime: { $exists: false }
    }).sort({ actualEntryTime: -1 });

    if (activeReservation) {
      activeReservation.violations.push({
        type,
        description,
        time: new Date(),
        location: location || [],
        speed
      });
      await activeReservation.save();
    }

    vehicle.violationCount = (vehicle.violationCount || 0) + 1;
    vehicle.lastViolationAt = new Date();

    if (type === 'speeding' || vehicle.violationCount >= 3) {
      vehicle.restricted = true;
      vehicle.restrictionReason = type === 'speeding' ? '超速行驶' : '多次违规';
      vehicle.restrictionEnd = new Date(Date.now() + (vehicle.violationCount >= 3 ? 30 : 7) * 24 * 60 * 60 * 1000);
    }

    await vehicle.save();

    logger.warn(`Violation recorded for vehicle ${vehicle.plateNumber}: ${type} - ${description}`);

    const guards = await User.find({
      role: { $in: ['guard', 'safety_manager'] },
      status: 'active'
    }).select('_id');

    await notificationService.createNotification({
      type: 'vehicle',
      priority: 'high',
      title: '车辆违规告警',
      content: `车辆 ${vehicle.plateNumber} ${type === 'speeding' ? '超速' : '违规'}: ${description}`,
      relatedId: vehicle._id,
      relatedType: 'Vehicle',
      recipients: guards.map(g => g._id),
      channels: ['websocket', 'push'],
      alertLevel: type === 'speeding' ? 'orange' : 'yellow'
    });

    return vehicle;
  }

  async updateVehicleLocation(plateNumber, locationData) {
    const vehicle = await Vehicle.findOne({ plateNumber });
    if (!vehicle) {
      throw new Error('Vehicle not found');
    }

    if (!vehicle.isInPark) {
      throw new Error('Vehicle is not in the park');
    }

    const { longitude, latitude, speed } = locationData;

    vehicle.currentLocation = {
      type: 'Point',
      coordinates: [longitude, latitude]
    };

    if (speed !== undefined) {
      vehicle.speed = speed;
      
      if (speed > vehicle.maxSpeedLimit) {
        await this.recordViolation(vehicle._id, {
          type: 'speeding',
          description: `超速行驶: ${speed} km/h，限速: ${vehicle.maxSpeedLimit} km/h`,
          speed,
          location: [longitude, latitude]
        });
      }
    }

    await vehicle.save();

    return vehicle;
  }

  async getReservations(options = {}) {
    const { page = 1, limit = 20, status, plateNumber, startDate, endDate, vehicleType } = options;
    const query = {};

    if (status) query.status = status;
    if (plateNumber) query.plateNumber = new RegExp(plateNumber, 'i');
    if (vehicleType) query.vehicleType = vehicleType;
    if (startDate || endDate) {
      query.plannedEntryTime = {};
      if (startDate) query.plannedEntryTime.$gte = new Date(startDate);
      if (endDate) query.plannedEntryTime.$lte = new Date(endDate);
    }

    const reservations = await VehicleReservation.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('vehicleId', 'plateNumber vehicleType status violationCount restricted')
      .populate('approvedBy rejectedBy checkInBy checkOutBy', 'realName role');

    const total = await VehicleReservation.countDocuments(query);

    return {
      reservations,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    };
  }

  async getVehiclesInPark(zone, includeRestricted = false) {
    const query = { isInPark: true };
    if (!includeRestricted) query.restricted = false;
    if (zone) query.approvedZone = zone;

    const vehicles = await Vehicle.find(query)
      .sort({ entryTime: -1 })
      .select('plateNumber vehicleType transportMaterial materialDangerLevel driverName driverPhone entryTime currentLocation speed approvedZone violationCount restricted');

    return vehicles;
  }

  async getVehicleStats() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const totalVehicles = await Vehicle.countDocuments();
    const inPark = await Vehicle.countDocuments({ isInPark: true });
    const restricted = await Vehicle.countDocuments({ restricted: true });
    
    const todayReservations = await VehicleReservation.countDocuments({
      createdAt: { $gte: today }
    });
    
    const todayApproved = await VehicleReservation.countDocuments({
      createdAt: { $gte: today },
      status: 'approved'
    });
    
    const todayRejected = await VehicleReservation.countDocuments({
      createdAt: { $gte: today },
      status: 'rejected'
    });

    const violationsToday = await VehicleReservation.aggregate([
      { $match: { createdAt: { $gte: today } } },
      { $unwind: '$violations' },
      { $count: 'count' }
    ]);

    return {
      totalVehicles,
      inPark,
      restricted,
      todayReservations,
      todayApproved,
      todayRejected,
      todayViolations: violationsToday[0]?.count || 0,
      approvalRate: todayReservations > 0 ? (todayApproved / todayReservations * 100).toFixed(1) : 0
    };
  }
}

module.exports = new VehicleService();
