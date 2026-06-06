const express = require('express');
const { protect, restrictTo } = require('../middleware/auth');
const drillService = require('../services/drillService');
const { Drill } = require('../models');
const AppError = require('../utils/appError');

const router = express.Router();

router.get('/recommended-subjects', protect, async (req, res, next) => {
  try {
    const { zone } = req.query;
    const subjects = await drillService.getRecommendedSubjects(zone);

    res.status(200).json({
      status: 'success',
      data: { subjects }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/recommended-plan/:subject', protect, async (req, res, next) => {
  try {
    const { subject } = req.params;
    const { zone } = req.query;
    
    const plan = await drillService.getRecommendedPlan(subject, zone);

    res.status(200).json({
      status: 'success',
      data: { plan }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/', protect, restrictTo('admin', 'safety_manager'), async (req, res, next) => {
  try {
    const drill = await drillService.createDrill(req.body, req.user._id);

    res.status(201).json({
      status: 'success',
      data: { drill }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, zone, subject, startDate, endDate } = req.query;
    
    const result = await drillService.getDrills({
      page: parseInt(page),
      limit: parseInt(limit),
      status,
      zone,
      subject,
      startDate,
      endDate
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
    const { zone, startDate, endDate } = req.query;
    const stats = await drillService.getDrillStats(zone, startDate, endDate);

    res.status(200).json({
      status: 'success',
      data: { stats }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/:drillId', protect, async (req, res, next) => {
  try {
    const { drillId } = req.params;
    
    const drill = await drillService.getDrillById(drillId);
    if (!drill) {
      return next(new AppError('演练不存在', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { drill }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/:drillId/start', protect, async (req, res, next) => {
  try {
    const { drillId } = req.params;
    
    const drill = await drillService.startDrill(drillId, req.user._id);

    res.status(200).json({
      status: 'success',
      data: { drill }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/:drillId/end', protect, async (req, res, next) => {
  try {
    const { drillId } = req.params;
    const evaluationData = req.body;
    
    const drill = await drillService.endDrill(drillId, req.user._id, evaluationData);

    res.status(200).json({
      status: 'success',
      data: { drill }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
