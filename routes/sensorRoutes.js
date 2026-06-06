const express = require('express');
const { protect, restrictTo } = require('../middleware/auth');
const safetyAlertService = require('../services/safetyAlertService');
const { Sensor, SensorData, Hazard, Alert, ControlSignal, WorkOrder } = require('../models');
const AppError = require('../utils/appError');

const router = express.Router();

router.post('/data', async (req, res, next) => {
  try {
    const { sensorId, sensorCode, value, values, timestamp, metadata, quality } = req.body;

    if (!sensorId && !sensorCode) {
      return next(new AppError('缺少传感器ID或传感器编号', 400));
    }

    if (sensorCode && values) {
      const sensor = await Sensor.findOne({ sensorId: sensorCode });
      if (!sensor) {
        return next(new AppError(`传感器 ${sensorCode} 不存在`, 404));
      }

      const results = [];
      for (const [type, val] of Object.entries(values)) {
        if (sensor.type === type || (sensor.parameters && sensor.parameters[type])) {
          const result = await safetyAlertService.processSensorData({
            sensorId: sensor.sensorId,
            value: val,
            timestamp: timestamp ? new Date(timestamp) : new Date(),
            metadata,
            quality
          });
          if (result) {
            results.push({ type, ...result });
          }
        }
      }

      const levelMap = { safe: 'safe', yellow: 'warning', orange: 'danger', red: 'critical' };
      const alertLevel = results.length > 0 ? results[0].safetyLevel : 'safe';

      return res.status(200).json({
        status: 'success',
        data: {
          alertLevel: levelMap[alertLevel] || alertLevel,
          safetyLevel: alertLevel,
          results
        }
      });
    }

    if (sensorId && value !== undefined) {
      const result = await safetyAlertService.processSensorData({
        sensorId,
        value,
        timestamp: timestamp ? new Date(timestamp) : new Date(),
        metadata,
        quality
      });

      const levelMap = { safe: 'safe', yellow: 'warning', orange: 'danger', red: 'critical' };

      res.status(200).json({
        status: 'success',
        data: {
          ...result,
          alertLevel: result ? (levelMap[result.safetyLevel] || result.safetyLevel) : 'safe',
          safetyLevel: result ? result.safetyLevel : 'safe'
        }
      });
    } else {
      return next(new AppError('缺少数据值或values字段', 400));
    }
  } catch (error) {
    next(error);
  }
});

router.post('/data/batch', async (req, res, next) => {
  try {
    const { data } = req.body;

    if (!Array.isArray(data) || data.length === 0) {
      return next(new AppError('请提供批量传感器数据', 400));
    }

    const results = [];
    for (const item of data) {
      try {
        const result = await safetyAlertService.processSensorData({
          sensorId: item.sensorId,
          value: item.value,
          timestamp: item.timestamp ? new Date(item.timestamp) : new Date(),
          metadata: item.metadata
        });
        results.push(result);
      } catch (err) {
        results.push({ error: err.message, sensorId: item.sensorId });
      }
    }

    res.status(200).json({
      status: 'success',
      processed: results.filter(r => !r.error).length,
      failed: results.filter(r => r.error).length,
      data: results
    });
  } catch (error) {
    next(error);
  }
});

router.get('/sensors', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, type, status, hazardId, zone } = req.query;
    const query = {};

    if (type) query.type = type;
    if (status) query.status = status;
    if (hazardId) query.hazardId = hazardId;
    if (zone) query.zone = zone;

    const sensors = await Sensor.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('hazardId', 'name hazardCode status');

    const total = await Sensor.countDocuments(query);

    res.status(200).json({
      status: 'success',
      data: {
        sensors,
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/sensors/:sensorId', protect, async (req, res, next) => {
  try {
    const { sensorId } = req.params;
    
    const sensor = await Sensor.findOne({ sensorId })
      .populate('hazardId', 'name hazardCode status location');

    if (!sensor) {
      return next(new AppError('传感器不存在', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { sensor }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/sensors/:sensorId/data', protect, async (req, res, next) => {
  try {
    const { sensorId } = req.params;
    const { page = 1, limit = 100, startDate, endDate } = req.query;

    const query = { sensorId };
    if (startDate || endDate) {
      query.timestamp = {};
      if (startDate) query.timestamp.$gte = new Date(startDate);
      if (endDate) query.timestamp.$lte = new Date(endDate);
    }

    const sensorData = await SensorData.find(query)
      .sort({ timestamp: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const total = await SensorData.countDocuments(query);

    res.status(200).json({
      status: 'success',
      data: {
        sensorData,
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/hazards', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, riskLevel, zone } = req.query;
    const query = {};

    if (status) query.status = status;
    if (riskLevel) query.riskLevel = riskLevel;
    if (zone) query['location.zone'] = zone;

    const hazards = await Hazard.find(query)
      .sort({ riskLevel: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const total = await Hazard.countDocuments(query);

    res.status(200).json({
      status: 'success',
      data: {
        hazards,
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/hazards/:hazardId', protect, async (req, res, next) => {
  try {
    const { hazardId } = req.params;
    
    const hazard = await Hazard.findById(hazardId)
      .populate('sensors');

    if (!hazard) {
      return next(new AppError('危险源不存在', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { hazard }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/alerts', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, level, type, startDate, endDate, zone } = req.query;
    const query = {};

    if (status) query.status = status;
    if (level) query.level = level;
    if (type) query.type = type;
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
      .populate('sensorId', 'sensorId type')
      .populate('acknowledgedBy', 'realName role')
      .populate('resolvedBy', 'realName role')
      .populate('workOrderId', 'orderId title status');

    const total = await Alert.countDocuments(query);

    res.status(200).json({
      status: 'success',
      data: {
        alerts,
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/alerts/:alertId/acknowledge', protect, async (req, res, next) => {
  try {
    const { alertId } = req.params;
    
    const alert = await Alert.findById(alertId);
    if (!alert) {
      return next(new AppError('预警不存在', 404));
    }

    if (alert.status !== 'pending') {
      return next(new AppError('预警已被处理', 400));
    }

    alert.status = 'acknowledged';
    alert.acknowledgedBy = req.user._id;
    alert.acknowledgedAt = new Date();
    await alert.save();

    const ws = require('../sockets/websocket').getWebSocket();
    ws.sendAlert(alert, 'acknowledged');

    res.status(200).json({
      status: 'success',
      data: { alert }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/alerts/:alertId/resolve', protect, async (req, res, next) => {
  try {
    const { alertId } = req.params;
    const { resolution } = req.body;
    
    const alert = await Alert.findById(alertId);
    if (!alert) {
      return next(new AppError('预警不存在', 404));
    }

    if (alert.status === 'resolved') {
      return next(new AppError('预警已被解决', 400));
    }

    alert.status = 'resolved';
    alert.resolvedBy = req.user._id;
    alert.resolvedAt = new Date();
    alert.resolution = resolution;
    await alert.save();

    const ws = require('../sockets/websocket').getWebSocket();
    ws.sendAlert(alert, 'resolved');

    res.status(200).json({
      status: 'success',
      data: { alert }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/control-signals', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, type, startDate, endDate } = req.query;
    const query = {};

    if (status) query.status = status;
    if (type) query.type = type;
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const signals = await ControlSignal.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('alertId', 'alertId level title')
      .populate('hazardId', 'name hazardCode');

    const total = await ControlSignal.countDocuments(query);

    res.status(200).json({
      status: 'success',
      data: {
        signals,
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/workorders', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, type, priority, assignedTo, startDate, endDate } = req.query;
    const query = {};

    if (status) query.status = status;
    if (type) query.type = type;
    if (priority) query.priority = priority;
    if (assignedTo) query.assignedTo = assignedTo;
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const workOrders = await WorkOrder.find(query)
      .sort({ priority: 1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('assignedTo', 'realName phone role')
      .populate('alertId', 'alertId level title')
      .populate('hazardId', 'name hazardCode')
      .populate('equipmentId', 'equipmentId name');

    const total = await WorkOrder.countDocuments(query);

    res.status(200).json({
      status: 'success',
      data: {
        workOrders,
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/workorders/:orderId/start', protect, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    
    const workOrder = await WorkOrder.findOne({ orderId });
    if (!workOrder) {
      return next(new AppError('工单不存在', 404));
    }

    if (workOrder.status !== 'assigned') {
      return next(new AppError('工单状态不正确', 400));
    }

    workOrder.status = 'in_progress';
    workOrder.startedAt = new Date();
    workOrder.startedBy = req.user._id;
    await workOrder.save();

    const ws = require('../sockets/websocket').getWebSocket();
    ws.sendWorkOrderUpdate(workOrder, 'started');

    res.status(200).json({
      status: 'success',
      data: { workOrder }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/workorders/:orderId/complete', protect, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const { result, photos } = req.body;
    
    const workOrder = await WorkOrder.findOne({ orderId });
    if (!workOrder) {
      return next(new AppError('工单不存在', 404));
    }

    if (workOrder.status !== 'in_progress') {
      return next(new AppError('工单状态不正确', 400));
    }

    workOrder.status = 'completed';
    workOrder.completedBy = req.user._id;
    workOrder.completedAt = new Date();
    workOrder.resolution = result;
    if (photos) workOrder.photos = photos;
    await workOrder.save();

    const ws = require('../sockets/websocket').getWebSocket();
    ws.sendWorkOrderUpdate(workOrder, 'completed');

    res.status(200).json({
      status: 'success',
      data: { workOrder }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/stats/overview', protect, async (req, res, next) => {
  try {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const [
      totalHazards,
      activeAlerts,
      pendingWorkOrders,
      todayAlerts,
      todaySensorData
    ] = await Promise.all([
      Hazard.countDocuments({ status: { $in: ['normal', 'maintenance'] } }),
      Alert.countDocuments({ status: { $in: ['pending', 'acknowledged'] } }),
      WorkOrder.countDocuments({ status: { $in: ['assigned', 'in_progress', 'escalated'] } }),
      Alert.countDocuments({ createdAt: { $gte: today } }),
      SensorData.countDocuments({ timestamp: { $gte: today } })
    ]);

    const alertsByLevel = await Alert.aggregate([
      { $match: { status: { $in: ['pending', 'acknowledged'] } } },
      { $group: { _id: '$level', count: { $sum: 1 } } }
    ]);

    const workOrdersByPriority = await WorkOrder.aggregate([
      { $match: { status: { $in: ['assigned', 'in_progress', 'escalated'] } } },
      { $group: { _id: '$priority', count: { $sum: 1 } } }
    ]);

    res.status(200).json({
      status: 'success',
      data: {
        totalHazards,
        activeAlerts,
        pendingWorkOrders,
        todayAlerts,
        todaySensorData,
        alertsByLevel: alertsByLevel.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
        workOrdersByPriority: workOrdersByPriority.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {})
      }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
