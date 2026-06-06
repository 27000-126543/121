const express = require('express');
const { protect, restrictTo } = require('../middleware/auth');
const inspectionService = require('../services/inspectionService');
const { WorkOrder, HiddenDanger, User } = require('../models');
const AppError = require('../utils/appError');
const multer = require('multer');

const router = express.Router();

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new AppError('只允许上传图片文件', 400), false);
    }
  }
});

router.post('/workorders/:orderId/submit', protect, upload.array('photos', 10), async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const { inspectionData } = req.body;
    
    if (!inspectionData) {
      return next(new AppError('请提供巡检数据', 400));
    }

    const parsedData = typeof inspectionData === 'string' 
      ? JSON.parse(inspectionData) 
      : inspectionData;

    const photos = req.files ? req.files.map(file => ({
      filename: file.originalname,
      mimetype: file.mimetype,
      size: file.size,
      data: file.buffer.toString('base64')
    })) : [];

    const result = await inspectionService.submitInspectionResult(
      orderId,
      req.user._id,
      parsedData,
      photos
    );

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.get('/workorders', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, type, priority, startDate, endDate } = req.query;
    const query = {
      type: { $in: ['inspection', 'emergency_response', 'hidden_danger'] }
    };

    if (req.user.role === 'inspector' || req.user.role === 'operator') {
      query.assignedTo = req.user._id;
    }
    if (status) query.status = status;
    if (type) query.type = type;
    if (priority) query.priority = priority;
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
      .populate('hazardId', 'name hazardCode')
      .populate('hiddenDangerId', 'type severity');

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

router.get('/workorders/:orderId', protect, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    
    const workOrder = await WorkOrder.findOne({ orderId })
      .populate('assignedTo', 'realName phone role')
      .populate('hazardId', 'name hazardCode location')
      .populate('hiddenDangerId', 'type severity status')
      .populate('startedBy completedBy', 'realName role');

    if (!workOrder) {
      return next(new AppError('工单不存在', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { workOrder }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/workorders/:orderId/accept', protect, async (req, res, next) => {
  try {
    const { orderId } = req.params;
    
    const workOrder = await WorkOrder.findOne({ orderId });
    if (!workOrder) {
      return next(new AppError('工单不存在', 404));
    }

    if (workOrder.assignedTo.toString() !== req.user._id.toString()) {
      return next(new AppError('您没有权限操作此工单', 403));
    }

    if (workOrder.status !== 'assigned') {
      return next(new AppError('工单状态不正确', 400));
    }

    workOrder.status = 'in_progress';
    workOrder.startedAt = new Date();
    workOrder.startedBy = req.user._id;
    await workOrder.save();

    const ws = require('../sockets/websocket').getWebSocket();
    ws.sendWorkOrderUpdate(workOrder, 'accepted');

    res.status(200).json({
      status: 'success',
      data: { workOrder }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/dangers/:dangerId/rectify', protect, async (req, res, next) => {
  try {
    const { dangerId } = req.params;
    const { rectificationPlan } = req.body;
    
    const result = await inspectionService.startRectification(
      dangerId,
      req.user._id,
      rectificationPlan
    );

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.put('/dangers/:dangerId/complete', protect, upload.array('photos', 10), async (req, res, next) => {
  try {
    const { dangerId } = req.params;
    const { rectificationResult } = req.body;
    
    if (!rectificationResult) {
      return next(new AppError('请提供整改结果', 400));
    }

    const parsedData = typeof rectificationResult === 'string'
      ? JSON.parse(rectificationResult)
      : rectificationResult;

    const photos = req.files ? req.files.map(file => ({
      filename: file.originalname,
      mimetype: file.mimetype,
      size: file.size,
      data: file.buffer.toString('base64')
    })) : [];

    const result = await inspectionService.completeRectification(
      dangerId,
      req.user._id,
      parsedData,
      photos
    );

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.put('/dangers/:dangerId/verify', protect, restrictTo('safety_manager', 'admin', 'inspector'), async (req, res, next) => {
  try {
    const { dangerId } = req.params;
    const { verificationResult, comments } = req.body;
    
    const result = await inspectionService.verifyRectification(
      dangerId,
      req.user._id,
      verificationResult,
      comments
    );

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.get('/dangers', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, type, severity, zone, startDate, endDate } = req.query;
    const query = {};

    if (status) query.status = status;
    if (type) query.type = type;
    if (severity) query.severity = severity;
    if (zone) query.zone = zone;
    if (startDate || endDate) {
      query.identifiedAt = {};
      if (startDate) query.identifiedAt.$gte = new Date(startDate);
      if (endDate) query.identifiedAt.$lte = new Date(endDate);
    }

    const dangers = await HiddenDanger.find(query)
      .sort({ severity: 1, identifiedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('identifiedBy', 'realName role')
      .populate('assignedTeam', 'name teamCode')
      .populate('assignedTo', 'realName role')
      .populate('verifiedBy', 'realName role');

    const total = await HiddenDanger.countDocuments(query);

    res.status(200).json({
      status: 'success',
      data: {
        dangers,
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

router.get('/dangers/:dangerId', protect, async (req, res, next) => {
  try {
    const { dangerId } = req.params;
    
    const danger = await HiddenDanger.findById(dangerId)
      .populate('identifiedBy', 'realName role phone')
      .populate('assignedTeam', 'name teamCode members')
      .populate('assignedTo', 'realName role phone')
      .populate('verifiedBy', 'realName role')
      .populate('workOrderId', 'orderId title status');

    if (!danger) {
      return next(new AppError('隐患不存在', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { danger }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/stats', protect, async (req, res, next) => {
  try {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [
      totalDangers,
      pendingDangers,
      rectifyingDangers,
      todayDangers,
      monthDangers,
      totalWorkOrders,
      pendingWorkOrders,
      todayWorkOrders
    ] = await Promise.all([
      HiddenDanger.countDocuments(),
      HiddenDanger.countDocuments({ status: { $in: ['identified', 'assigned'] } }),
      HiddenDanger.countDocuments({ status: 'rectifying' }),
      HiddenDanger.countDocuments({ identifiedAt: { $gte: today } }),
      HiddenDanger.countDocuments({ identifiedAt: { $gte: thisMonth } }),
      WorkOrder.countDocuments({ type: { $in: ['inspection', 'emergency_response', 'hidden_danger'] } }),
      WorkOrder.countDocuments({
        type: { $in: ['inspection', 'emergency_response', 'hidden_danger'] },
        status: { $in: ['assigned', 'in_progress'] }
      }),
      WorkOrder.countDocuments({
        type: { $in: ['inspection', 'emergency_response', 'hidden_danger'] },
        createdAt: { $gte: today }
      })
    ]);

    const dangersBySeverity = await HiddenDanger.aggregate([
      { $group: { _id: '$severity', count: { $sum: 1 } } }
    ]);

    const dangersByType = await HiddenDanger.aggregate([
      { $group: { _id: '$type', count: { $sum: 1 } } }
    ]);

    const rectificationRate = totalDangers > 0
      ? ((totalDangers - pendingDangers - rectifyingDangers) / totalDangers * 100).toFixed(1)
      : 0;

    res.status(200).json({
      status: 'success',
      data: {
        totalDangers,
        pendingDangers,
        rectifyingDangers,
        todayDangers,
        monthDangers,
        totalWorkOrders,
        pendingWorkOrders,
        todayWorkOrders,
        rectificationRate,
        dangersBySeverity: dangersBySeverity.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
        dangersByType: dangersByType.reduce((acc, item) => {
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
