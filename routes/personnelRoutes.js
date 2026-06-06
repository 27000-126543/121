const express = require('express');
const { protect, restrictTo } = require('../middleware/auth');
const personnelLocationService = require('../services/personnelLocationService');
const { PersonnelLocation, User, Alert, Zone } = require('../models');
const AppError = require('../utils/appError');

const router = express.Router();

router.post('/location', async (req, res, next) => {
  try {
    const {
      userId, longitude, latitude, altitude, accuracy,
      speed, bearing, batteryLevel, deviceInfo, timestamp
    } = req.body;

    if (!userId || longitude === undefined || latitude === undefined) {
      return next(new AppError('缺少用户ID或位置信息', 400));
    }

    const result = await personnelLocationService.updateLocation(
      userId,
      { longitude, latitude, altitude, accuracy, speed, bearing, batteryLevel, deviceInfo, timestamp }
    );

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.post('/sos', protect, async (req, res, next) => {
  try {
    const { longitude, latitude, message } = req.body;

    if (longitude === undefined || latitude === undefined) {
      return next(new AppError('缺少位置信息', 400));
    }

    const result = await personnelLocationService.triggerSOS(
      req.user._id,
      { longitude, latitude, message }
    );

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.get('/locations/realtime', protect, async (req, res, next) => {
  try {
    const { zone, role, page = 1, limit = 50 } = req.query;

    const result = await personnelLocationService.getAllPersonnelLocations({
      zone,
      role,
      page: parseInt(page),
      limit: parseInt(limit)
    });

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.get('/locations/:userId/trajectory', protect, async (req, res, next) => {
  try {
    const { userId } = req.params;
    const { startTime, endTime } = req.query;

    if (!startTime || !endTime) {
      return next(new AppError('请提供开始和结束时间', 400));
    }

    const result = await personnelLocationService.getPersonnelTrajectory(
      userId,
      new Date(startTime),
      new Date(endTime)
    );

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.get('/locations/zone-occupancy', protect, async (req, res, next) => {
  try {
    const result = await personnelLocationService.getZoneOccupancy();

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.get('/locations/me', protect, async (req, res, next) => {
  try {
    const location = await PersonnelLocation.findOne({
      userId: req.user._id,
      isActive: true
    }).sort({ timestamp: -1 });

    res.status(200).json({
      status: 'success',
      data: { location }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/alerts', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, type, startDate, endDate, zone } = req.query;
    const query = {
      type: { $in: ['personnel', 'unauthorized_zone', 'stationary_timeout', 'sos'] }
    };

    if (status) query.status = status;
    if (type) query.subType = type;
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
      .populate('userId', 'realName role phone')
      .populate('acknowledgedBy resolvedBy', 'realName role');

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
      return next(new AppError('告警不存在', 404));
    }

    if (alert.status !== 'pending') {
      return next(new AppError('告警已被处理', 400));
    }

    alert.status = 'acknowledged';
    alert.acknowledgedBy = req.user._id;
    alert.acknowledgedAt = new Date();
    await alert.save();

    const ws = require('../sockets/websocket').getWebSocket();
    ws.sendPersonnelAlert(alert);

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
      return next(new AppError('告警不存在', 404));
    }

    if (alert.status === 'resolved') {
      return next(new AppError('告警已被解决', 400));
    }

    alert.status = 'resolved';
    alert.resolvedBy = req.user._id;
    alert.resolvedAt = new Date();
    alert.resolution = resolution;
    await alert.save();

    const ws = require('../sockets/websocket').getWebSocket();
    ws.sendPersonnelAlert(alert);

    res.status(200).json({
      status: 'success',
      data: { alert }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/users', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, role, status, zone } = req.query;
    const query = {};

    if (role) query.role = role;
    if (status) query.status = status;
    if (zone) query.zone = zone;

    const users = await User.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select('-password -passwordResetToken -passwordResetExpires');

    const total = await User.countDocuments(query);

    res.status(200).json({
      status: 'success',
      data: {
        users,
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

router.get('/users/:userId', protect, async (req, res, next) => {
  try {
    const { userId } = req.params;
    
    const user = await User.findById(userId)
      .select('-password -passwordResetToken -passwordResetExpires');

    if (!user) {
      return next(new AppError('用户不存在', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { user }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/zones', protect, async (req, res, next) => {
  try {
    const { status } = req.query;
    const query = {};
    if (status) query.status = status;

    const zones = await Zone.find(query).sort({ name: 1 });

    res.status(200).json({
      status: 'success',
      data: { zones }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/zones/:zoneId', protect, async (req, res, next) => {
  try {
    const { zoneId } = req.params;
    
    const zone = await Zone.findById(zoneId);
    if (!zone) {
      return next(new AppError('区域不存在', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { zone }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/stats/overview', protect, async (req, res, next) => {
  try {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    const [
      totalPersonnel,
      activePersonnel,
      activeAlerts,
      todayAlerts,
      sosAlerts,
      zoneOccupancy
    ] = await Promise.all([
      User.countDocuments({ status: 'active' }),
      PersonnelLocation.countDocuments({
        timestamp: { $gte: oneHourAgo },
        isActive: true
      }),
      Alert.countDocuments({
        type: { $in: ['personnel', 'unauthorized_zone', 'stationary_timeout', 'sos'] },
        status: { $in: ['pending', 'acknowledged'] }
      }),
      Alert.countDocuments({
        type: { $in: ['personnel', 'unauthorized_zone', 'stationary_timeout', 'sos'] },
        createdAt: { $gte: today }
      }),
      Alert.countDocuments({
        subType: 'sos',
        status: { $in: ['pending', 'acknowledged'] }
      }),
      personnelLocationService.getZoneOccupancy()
    ]);

    const alertsByType = await Alert.aggregate([
      {
        $match: {
          type: { $in: ['personnel', 'unauthorized_zone', 'stationary_timeout', 'sos'] },
          createdAt: { $gte: today }
        }
      },
      { $group: { _id: '$subType', count: { $sum: 1 } } }
    ]);

    res.status(200).json({
      status: 'success',
      data: {
        totalPersonnel,
        activePersonnel,
        activeAlerts,
        todayAlerts,
        sosAlerts,
        zoneOccupancy,
        alertsByType: alertsByType.reduce((acc, item) => {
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
