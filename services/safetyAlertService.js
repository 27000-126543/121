const mongoose = require('mongoose');
const { SensorData, Hazard, Sensor, Alert, WorkOrder, ControlSignal, User } = require('../models');
const { generateAlertId, generateWorkOrderId, generateSignalId, calculateDistance, pointInPolygon } = require('../utils/helpers');
const notificationService = require('./notificationService');
const { getWebSocket } = require('../sockets/websocket');
const logger = require('../utils/logger');

class SafetyAlertService {
  async processSensorData(sensorDataInput) {
    const { sensorId, value, timestamp, quality = 'good' } = sensorDataInput;
    
    const sensor = await Sensor.findOne({ sensorId });
    if (!sensor) {
      throw new Error(`Sensor ${sensorId} not found`);
    }
    
    if (sensor.status !== 'online') {
      logger.warn(`Sensor ${sensorId} is ${sensor.status}, skipping data processing`);
      return null;
    }

    const hazard = await Hazard.findById(sensor.hazardId);
    if (!hazard || hazard.status !== 'normal') {
      logger.warn(`Hazard for sensor ${sensorId} not found or not normal`);
      return null;
    }

    const recentData = await SensorData.find({
      sensorId,
      timestamp: { $gte: new Date(Date.now() - 3600000) }
    }).sort({ timestamp: -1 }).limit(30);

    const { safetyLevel, trend, anomalyScore, prediction } = this.calculateSafetyMetrics(
      sensor.type, value, hazard.thresholds, recentData, hazard.materialProperties
    );

    const sensorData = new SensorData({
      sensorId,
      hazardId: hazard._id,
      sensorType: sensor.type,
      value,
      unit: sensor.unit,
      timestamp: timestamp || new Date(),
      quality,
      anomalyScore,
      safetyLevel,
      trend,
      prediction
    });

    await sensorData.save();

    sensor.lastValue = value;
    sensor.lastDataTime = new Date();
    await sensor.save();

    const overallSafety = await this.calculateHazardSafetyLevel(hazard._id);
    hazard.safetyLevel = overallSafety;
    hazard.lastSafetyCalculation = new Date();
    await hazard.save();

    if (safetyLevel !== 'safe') {
      const alert = await this.createAlert(hazard, sensor, sensorData, safetyLevel);
      
      await this.triggerControlSignals(hazard, alert, safetyLevel);
      
      const workOrder = await this.assignEmergencyWorkOrder(hazard, alert);
      
      alert.workOrderId = workOrder._id;
      await alert.save();
      
      const ws = getWebSocket();
      ws.sendAlert(alert, null);
      ws.sendWorkOrderUpdate(workOrder, 'created');

      return { sensorData, safetyLevel, alert, workOrder, overallSafety };
    }

    return { sensorData, safetyLevel, overallSafety };
  }

  calculateSafetyMetrics(sensorType, value, thresholds, historicalData, materialProps) {
    const sensorThresholds = thresholds[sensorType] || thresholds.temperature;
    let safetyLevel = 'safe';
    let trend = 'stable';
    let anomalyScore = 0;

    if (value >= sensorThresholds.red) {
      safetyLevel = 'red';
    } else if (value >= sensorThresholds.orange) {
      safetyLevel = 'orange';
    } else if (value >= sensorThresholds.yellow) {
      safetyLevel = 'yellow';
    }

    if (historicalData.length >= 5) {
      const recentValues = historicalData.slice(0, 5).map(d => d.value);
      const avgRecent = recentValues.reduce((a, b) => a + b, 0) / recentValues.length;
      const olderValues = historicalData.slice(5, 15).map(d => d.value);
      const avgOlder = olderValues.length ? olderValues.reduce((a, b) => a + b, 0) / olderValues.length : avgRecent;
      
      const changeRate = (avgRecent - avgOlder) / avgOlder * 100;
      if (changeRate > 5) trend = 'rising';
      else if (changeRate < -5) trend = 'falling';

      const stdDev = Math.sqrt(historicalData.reduce((sum, d) => sum + Math.pow(d.value - avgRecent, 2), 0) / historicalData.length);
      anomalyScore = Math.abs(value - avgRecent) / (stdDev || 1);

      if (trend === 'rising' && anomalyScore > 2) {
        if (safetyLevel === 'safe' && value * 1.1 >= sensorThresholds.yellow) {
          safetyLevel = 'yellow';
        }
      }
    }

    if (materialProps && materialProps.toxic && safetyLevel !== 'safe') {
      if (safetyLevel === 'yellow') safetyLevel = 'orange';
      else if (safetyLevel === 'orange') safetyLevel = 'red';
    }

    const prediction = {
      predictedValue: value + (trend === 'rising' ? value * 0.05 : trend === 'falling' ? -value * 0.05 : 0),
      predictedTime: new Date(Date.now() + 300000),
      confidence: Math.max(0.5, 1 - anomalyScore / 10)
    };

    return { safetyLevel, trend, anomalyScore, prediction };
  }

  async calculateHazardSafetyLevel(hazardId) {
    const sensors = await Sensor.find({ hazardId, status: 'online' });
    if (sensors.length === 0) return 'safe';

    const recentData = await SensorData.find({
      hazardId,
      timestamp: { $gte: new Date(Date.now() - 300000) }
    }).sort({ timestamp: -1 }).limit(sensors.length * 10);

    const maxLevel = { safe: 0, yellow: 1, orange: 2, red: 3 };
    let highestLevel = 'safe';

    for (const sensor of sensors) {
      const latestData = recentData.find(d => d.sensorId === sensor.sensorId);
      if (latestData && maxLevel[latestData.safetyLevel] > maxLevel[highestLevel]) {
        highestLevel = latestData.safetyLevel;
      }
    }

    const safetyMap = {
      safe: 'safe',
      yellow: 'warning',
      orange: 'danger',
      red: 'critical'
    };

    return safetyMap[highestLevel];
  }

  async createAlert(hazard, sensor, sensorData, level) {
    const sensorTypeNames = {
      temperature: '温度',
      pressure: '压力',
      level: '液位',
      gas: '气体浓度',
      flow: '流量',
      vibration: '振动',
      humidity: '湿度',
      ph: 'PH值'
    };

    const threshold = hazard.thresholds[sensor.type] || hazard.thresholds.temperature;
    const thresholdValue = threshold[level];

    const alert = new Alert({
      alertId: generateAlertId(),
      type: 'sensor',
      level,
      priority: level === 'red' ? 'urgent' : level === 'orange' ? 'high' : 'medium',
      title: `${hazard.name} ${sensorTypeNames[sensor.type]}超标`,
      description: `${sensor.name}检测到${sensorTypeNames[sensor.type]}: ${sensorData.value}${sensorData.unit}，超过${level}级阈值${thresholdValue}${sensorData.unit}`,
      hazardId: hazard._id,
      sensorId: sensor.sensorId,
      location: {
        type: 'Point',
        coordinates: hazard.location.coordinates,
        address: hazard.location.address,
        zone: hazard.location.zone
      },
      sensorData: {
        type: sensor.type,
        value: sensorData.value,
        unit: sensorData.unit,
        threshold: thresholdValue
      },
      status: 'pending',
      notifiedUsers: []
    });

    await alert.save();
    logger.warn(`Alert ${alert.alertId} created: ${alert.title}`);

    const safetyManagers = await User.find({
      role: { $in: ['safety_manager', 'admin', 'dispatcher'] },
      status: 'active'
    }).select('_id');

    const recipientIds = safetyManagers.map(u => u._id);
    if (hazard.responsiblePerson) {
      recipientIds.push(hazard.responsiblePerson);
    }

    const notification = await notificationService.sendAlertNotification(alert, recipientIds);
    alert.notifiedUsers = recipientIds;
    await alert.save();

    return alert;
  }

  async triggerControlSignals(hazard, alert, level) {
    const signals = [];
    const autoDevices = hazard.controlDevices.filter(d => d.autoControl && d.status === 'normal');

    for (const device of autoDevices) {
      let signalType;
      let reason;

      if (level === 'red') {
        if (device.type === 'sprinkler') {
          signalType = 'sprinkler_start';
          reason = '红色预警启动喷淋系统';
        } else if (device.type === 'valve') {
          signalType = 'valve_close';
          reason = '红色预警紧急关闭阀门';
        } else if (device.type === 'emergency_shutdown') {
          signalType = 'emergency_shutdown';
          reason = '红色预警紧急停机';
        } else if (device.type === 'exhaust_fan') {
          signalType = 'exhaust_fan_start';
          reason = '红色预警启动排风系统';
        }
      } else if (level === 'orange') {
        if (device.type === 'exhaust_fan') {
          signalType = 'exhaust_fan_start';
          reason = '橙色预警启动排风系统';
        } else if (device.type === 'sprinkler') {
          signalType = 'sprinkler_start';
          reason = '橙色预警预启动喷淋系统';
        }
      } else if (level === 'yellow') {
        if (device.type === 'exhaust_fan') {
          signalType = 'exhaust_fan_start';
          reason = '黄色预警启动排风系统';
        }
      }

      if (signalType) {
        const controlSignal = new ControlSignal({
          signalId: generateSignalId(),
          type: signalType,
          hazardId: hazard._id,
          alertId: alert._id,
          deviceId: device.deviceId,
          deviceName: device.name,
          triggeredBy: 'auto',
          reason,
          location: {
            type: 'Point',
            coordinates: hazard.location.coordinates,
            zone: hazard.location.zone
          },
          parameters: {
            duration: level === 'red' ? 3600 : 1800
          },
          status: 'sent',
          sentAt: new Date(),
          priority: level === 'red' ? 'urgent' : 'high'
        });

        await controlSignal.save();
        signals.push(controlSignal);
        device.status = 'activated';
        logger.info(`Control signal ${controlSignal.signalId} sent: ${signalType}`);
      }
    }

    await hazard.save();
    alert.controlSignals = signals.map(s => s._id);

    return signals;
  }

  async assignEmergencyWorkOrder(hazard, alert) {
    const nearestInspector = await this.findNearestInspector(hazard.location.coordinates);

    const priority = alert.level === 'red' ? 'urgent' : alert.level === 'orange' ? 'high' : 'medium';
    const dueMinutes = alert.level === 'red' ? 5 : alert.level === 'orange' ? 15 : 30;

    const workOrder = new WorkOrder({
      orderId: generateWorkOrderId(),
      type: 'emergency_inspection',
      priority,
      title: `紧急巡检: ${hazard.name} ${alert.level === 'red' ? '红色' : alert.level === 'orange' ? '橙色' : '黄色'}预警`,
      description: alert.description,
      hazardId: hazard._id,
      alertId: alert._id,
      location: {
        type: 'Point',
        coordinates: hazard.location.coordinates,
        address: hazard.location.address,
        zone: hazard.location.zone
      },
      assignedTo: nearestInspector._id,
      assignedAt: new Date(),
      dueDate: new Date(Date.now() + dueMinutes * 60000),
      requiredSkills: this.determineRequiredSkills(hazard),
      status: 'assigned'
    });

    await workOrder.save();
    logger.info(`Work order ${workOrder.orderId} assigned to ${nearestInspector.realName}`);

    await notificationService.sendWorkOrderNotification(workOrder, [nearestInspector._id], 'created');

    return workOrder;
  }

  async findNearestInspector(coordinates) {
    const inspectors = await User.find({
      role: 'inspector',
      status: 'active'
    }).select('realName phone location lastLocationUpdate skills');

    if (inspectors.length === 0) {
      const safetyManager = await User.findOne({
        role: 'safety_manager',
        status: 'active'
      });
      if (!safetyManager) {
        throw new Error('No available personnel found');
      }
      return safetyManager;
    }

    let nearest = inspectors[0];
    let minDistance = Infinity;

    for (const inspector of inspectors) {
      if (inspector.location && inspector.location.coordinates) {
        const distance = calculateDistance(coordinates, inspector.location.coordinates);
        if (distance < minDistance) {
          minDistance = distance;
          nearest = inspector;
        }
      }
    }

    return nearest;
  }

  determineRequiredSkills(hazard) {
    const skills = [];
    const props = hazard.materialProperties || {};

    if (props.flammable || props.explosive) {
      skills.push('fire_fighting');
    }
    if (props.toxic || props.corrosive) {
      skills.push('hazmat');
    }
    if (props.chemical) {
      skills.push('chemical');
    }
    if (hazard.type === 'pressure_vessel' || hazard.type === 'tank') {
      skills.push('mechanical');
    }

    return skills;
  }

  async getSensorHistory(sensorId, startTime, endTime) {
    const query = { sensorId };
    if (startTime) query.timestamp = { ...query.timestamp, $gte: new Date(startTime) };
    if (endTime) query.timestamp = { ...query.timestamp, $lte: new Date(endTime) };

    return await SensorData.find(query)
      .sort({ timestamp: 1 })
      .limit(10000);
  }

  async getHazardStatus(hazardId) {
    const hazard = await Hazard.findById(hazardId);
    if (!hazard) return null;

    const sensors = await Sensor.find({ hazardId });
    const recentAlerts = await Alert.find({
      hazardId,
      createdAt: { $gte: new Date(Date.now() - 86400000) }
    }).sort({ createdAt: -1 }).limit(10);

    const latestData = await SensorData.aggregate([
      { $match: { hazardId: new mongoose.Types.ObjectId(hazardId) } },
      { $sort: { timestamp: -1 } },
      {
        $group: {
          _id: '$sensorType',
          latest: { $first: '$$ROOT' }
        }
      }
    ]);

    return {
      hazard,
      sensors,
      recentAlerts,
      latestData: latestData.map(d => d.latest)
    };
  }

  async acknowledgeAlert(alertId, userId) {
    const alert = await Alert.findOne({ alertId });
    if (!alert) {
      throw new Error('Alert not found');
    }

    alert.status = 'acknowledged';
    alert.acknowledgedBy = userId;
    alert.acknowledgedAt = new Date();
    await alert.save();

    const ws = getWebSocket();
    ws.sendAlert(alert, null);

    return alert;
  }

  async resolveAlert(alertId, userId, resolution) {
    const alert = await Alert.findOne({ alertId });
    if (!alert) {
      throw new Error('Alert not found');
    }

    alert.status = 'resolved';
    alert.resolvedBy = userId;
    alert.resolvedAt = new Date();
    alert.resolution = resolution;
    await alert.save();

    const hazard = await Hazard.findById(alert.hazardId);
    if (hazard) {
      for (const device of hazard.controlDevices) {
        if (device.status === 'activated') {
          device.status = 'normal';
        }
      }
      await hazard.save();
    }

    if (alert.controlSignals && alert.controlSignals.length > 0) {
      await ControlSignal.updateMany(
        { _id: { $in: alert.controlSignals } },
        { $set: { status: 'completed', completedAt: new Date() } }
      );
    }

    const ws = getWebSocket();
    ws.sendAlert(alert, null);

    return alert;
  }

  async escalateAlert(alertId, userId, reason) {
    const alert = await Alert.findOne({ alertId });
    if (!alert) {
      throw new Error('Alert not found');
    }

    const higherAuthority = await User.findOne({
      role: { $in: ['admin', 'safety_manager'] },
      status: 'active'
    }).sort({ role: -1 });

    if (higherAuthority) {
      alert.status = 'escalated';
      alert.escalatedTo = higherAuthority._id;
      alert.escalatedAt = new Date();
      alert.escalationReason = reason;
      await alert.save();

      await notificationService.sendAlertNotification(alert, [higherAuthority._id]);

      const ws = getWebSocket();
      ws.sendAlert(alert, null);
    }

    return alert;
  }

  async getActiveAlerts(zone, level) {
    const query = {
      status: { $in: ['pending', 'acknowledged', 'processing'] }
    };

    if (level) query.level = level;
    if (zone) query['location.zone'] = zone;

    return await Alert.find(query)
      .sort({ level: -1, createdAt: -1 })
      .populate('hazardId', 'name code hazardLevel')
      .populate('acknowledgedBy', 'realName');
  }

  async getAlertHistory(options = {}) {
    const { page = 1, limit = 20, level, status, startDate, endDate, zone } = options;
    const query = {};

    if (level) query.level = level;
    if (status) query.status = status;
    if (zone) query['location.zone'] = zone;
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const alerts = await Alert.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('hazardId', 'name code')
      .populate('acknowledgedBy resolvedBy escalatedTo', 'realName role');

    const total = await Alert.countDocuments(query);

    return {
      alerts,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    };
  }
}

module.exports = new SafetyAlertService();
