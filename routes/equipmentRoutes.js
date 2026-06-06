const express = require('express');
const { protect, restrictTo } = require('../middleware/auth');
const fireEquipmentService = require('../services/fireEquipmentService');
const { FireEquipment, WorkOrder } = require('../models');
const AppError = require('../utils/appError');

const router = express.Router();

router.post('/', protect, restrictTo('admin', 'safety_manager', 'maintenance'), async (req, res, next) => {
  try {
    const equipment = await fireEquipmentService.addEquipment(req.body);

    res.status(201).json({
      status: 'success',
      data: { equipment }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, type, status, zone, healthStatus } = req.query;
    
    const result = await fireEquipmentService.getEquipment({
      page: parseInt(page),
      limit: parseInt(limit),
      type,
      status,
      zone,
      healthStatus: healthStatus ? parseInt(healthStatus) : undefined
    });

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.get('/stats', protect, async (req, res, next) => {
  try {
    const { zone } = req.query;
    const stats = await fireEquipmentService.getEquipmentStats(zone);

    res.status(200).json({
      status: 'success',
      data: { stats }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/:equipmentId', protect, async (req, res, next) => {
  try {
    const { equipmentId } = req.params;
    
    const equipment = await fireEquipmentService.getEquipmentById(equipmentId);
    if (!equipment) {
      return next(new AppError('设备不存在', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { equipment }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/:equipmentId', protect, restrictTo('admin', 'safety_manager', 'maintenance'), async (req, res, next) => {
  try {
    const { equipmentId } = req.params;
    
    const equipment = await fireEquipmentService.updateEquipment(equipmentId, req.body);

    res.status(200).json({
      status: 'success',
      data: { equipment }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/:equipmentId/inspection', protect, async (req, res, next) => {
  try {
    const { equipmentId } = req.params;
    const { pressure, result, comments } = req.body;
    
    if (!result) {
      return next(new AppError('请提供巡检结果', 400));
    }

    const equipment = await fireEquipmentService.recordInspection(
      equipmentId,
      { pressure, result, comments },
      req.user._id
    );

    res.status(200).json({
      status: 'success',
      data: { equipment }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/:equipmentId/maintenance/:orderId/complete', protect, async (req, res, next) => {
  try {
    const { equipmentId, orderId } = req.params;
    const { result, newPressure, newExpiryDate, cost, partsReplaced } = req.body;
    
    if (!result) {
      return next(new AppError('请提供维护结果', 400));
    }

    const resultData = await fireEquipmentService.completeMaintenance(
      equipmentId,
      orderId,
      { result, newPressure, newExpiryDate, cost, partsReplaced },
      req.user._id
    );

    res.status(200).json({
      status: 'success',
      data: resultData
    });
  } catch (error) {
    next(error);
  }
});

router.get('/check-status', protect, restrictTo('admin', 'safety_manager'), async (req, res, next) => {
  try {
    const result = await fireEquipmentService.checkEquipmentStatus();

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
    const { page = 1, limit = 20, status } = req.query;
    const query = {
      type: { $in: ['maintenance', 'equipment_replace'] }
    };

    if (status) query.status = status;
    if (req.user.role === 'maintenance') {
      query.assignedTo = req.user._id;
    }

    const workOrders = await WorkOrder.find(query)
      .sort({ priority: 1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('assignedTo', 'realName phone role')
      .populate('equipmentId', 'equipmentId name type');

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

module.exports = router;
