const express = require('express');
const { protect, restrictTo } = require('../middleware/auth');
const vehicleService = require('../services/vehicleService');
const { Vehicle, VehicleReservation } = require('../models');
const AppError = require('../utils/appError');

const router = express.Router();

router.post('/reservations', protect, async (req, res, next) => {
  try {
    const result = await vehicleService.createReservation(
      req.body,
      req.user._id
    );

    res.status(201).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.get('/reservations', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, plateNumber, startDate, endDate, vehicleType } = req.query;
    
    const result = await vehicleService.getReservations({
      page: parseInt(page),
      limit: parseInt(limit),
      status,
      plateNumber,
      startDate,
      endDate,
      vehicleType
    });

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.get('/reservations/:reservationId', protect, async (req, res, next) => {
  try {
    const { reservationId } = req.params;
    
    const reservation = await VehicleReservation.findOne({ reservationId })
      .populate('vehicleId')
      .populate('approvedBy rejectedBy checkInBy checkOutBy', 'realName role');

    if (!reservation) {
      return next(new AppError('预约不存在', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { reservation }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/reservations/:reservationId/approve', protect, restrictTo('guard', 'safety_manager', 'admin'), async (req, res, next) => {
  try {
    const { reservationId } = req.params;
    const { comments } = req.body;
    
    const reservation = await vehicleService.approveReservation(
      reservationId,
      req.user._id,
      comments
    );

    res.status(200).json({
      status: 'success',
      data: { reservation }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/reservations/:reservationId/reject', protect, restrictTo('guard', 'safety_manager', 'admin'), async (req, res, next) => {
  try {
    const { reservationId } = req.params;
    const { reason } = req.body;
    
    if (!reason) {
      return next(new AppError('请提供拒绝原因', 400));
    }

    const reservation = await vehicleService.rejectReservation(
      reservationId,
      req.user._id,
      reason
    );

    res.status(200).json({
      status: 'success',
      data: { reservation }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/reservations/:reservationId/checkin', protect, restrictTo('guard', 'safety_manager', 'admin'), async (req, res, next) => {
  try {
    const { reservationId } = req.params;
    
    const result = await vehicleService.checkIn(
      reservationId,
      req.user._id,
      req.body
    );

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.post('/checkout/:plateNumber', protect, restrictTo('guard', 'safety_manager', 'admin'), async (req, res, next) => {
  try {
    const { plateNumber } = req.params;
    
    const result = await vehicleService.checkOut(
      plateNumber,
      req.user._id,
      req.body
    );

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.post('/location', async (req, res, next) => {
  try {
    const { plateNumber, longitude, latitude, speed } = req.body;

    if (!plateNumber || longitude === undefined || latitude === undefined) {
      return next(new AppError('缺少车牌号或位置信息', 400));
    }

    const vehicle = await vehicleService.updateVehicleLocation(
      plateNumber,
      { longitude, latitude, speed }
    );

    res.status(200).json({
      status: 'success',
      data: { vehicle }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/in-park', protect, async (req, res, next) => {
  try {
    const { zone, includeRestricted } = req.query;
    
    const vehicles = await vehicleService.getVehiclesInPark(
      zone,
      includeRestricted === 'true'
    );

    res.status(200).json({
      status: 'success',
      data: { vehicles }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/vehicles', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, plateNumber, vehicleType, restricted } = req.query;
    const query = {};

    if (status) query.status = status;
    if (plateNumber) query.plateNumber = new RegExp(plateNumber, 'i');
    if (vehicleType) query.vehicleType = vehicleType;
    if (restricted !== undefined) query.restricted = restricted === 'true';

    const vehicles = await Vehicle.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const total = await Vehicle.countDocuments(query);

    res.status(200).json({
      status: 'success',
      data: {
        vehicles,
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

router.get('/vehicles/:plateNumber', protect, async (req, res, next) => {
  try {
    const { plateNumber } = req.params;
    
    const vehicle = await Vehicle.findOne({ plateNumber });
    if (!vehicle) {
      return next(new AppError('车辆不存在', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { vehicle }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/vehicles/:vehicleId/violation', protect, restrictTo('guard', 'safety_manager', 'admin'), async (req, res, next) => {
  try {
    const { vehicleId } = req.params;
    const { type, description, speed, location } = req.body;
    
    if (!type) {
      return next(new AppError('请提供违规类型', 400));
    }

    const vehicle = await vehicleService.recordViolation(
      vehicleId,
      { type, description, speed, location }
    );

    res.status(200).json({
      status: 'success',
      data: { vehicle }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/stats', protect, async (req, res, next) => {
  try {
    const stats = await vehicleService.getVehicleStats();

    res.status(200).json({
      status: 'success',
      data: { stats }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
