const express = require('express');
const { protect } = require('../middleware/auth');
const notificationService = require('../services/notificationService');
const { Notification } = require('../models');
const AppError = require('../utils/appError');

const router = express.Router();

router.get('/', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, status, type, priority, startDate, endDate } = req.query;
    
    const result = await notificationService.getUserNotifications(
      req.user._id,
      {
        page: parseInt(page),
        limit: parseInt(limit),
        status,
        type,
        priority,
        startDate,
        endDate
      }
    );

    res.status(200).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
});

router.get('/unread/count', protect, async (req, res, next) => {
  try {
    const count = await notificationService.getUnreadCount(req.user._id);

    res.status(200).json({
      status: 'success',
      data: { unreadCount: count }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/:notificationId/read', protect, async (req, res, next) => {
  try {
    const { notificationId } = req.params;
    
    const notification = await notificationService.markAsRead(
      notificationId,
      req.user._id
    );

    if (!notification) {
      return next(new AppError('通知不存在或无权限', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { notification }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/read-all', protect, async (req, res, next) => {
  try {
    const result = await notificationService.markAllAsRead(req.user._id);

    res.status(200).json({
      status: 'success',
      data: { updated: result.nModified || result }
    });
  } catch (error) {
    next(error);
  }
});

router.delete('/:notificationId', protect, async (req, res, next) => {
  try {
    const { notificationId } = req.params;
    
    const result = await notificationService.deleteNotification(
      notificationId,
      req.user._id
    );

    if (!result) {
      return next(new AppError('通知不存在或无权限', 404));
    }

    res.status(200).json({
      status: 'success',
      message: '删除成功'
    });
  } catch (error) {
    next(error);
  }
});

router.get('/settings', protect, async (req, res, next) => {
  try {
    const settings = await notificationService.getNotificationSettings(req.user._id);

    res.status(200).json({
      status: 'success',
      data: { settings }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/settings', protect, async (req, res, next) => {
  try {
    const settings = await notificationService.updateNotificationSettings(
      req.user._id,
      req.body
    );

    res.status(200).json({
      status: 'success',
      data: { settings }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
