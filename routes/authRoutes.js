const express = require('express');
const { User } = require('../models');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { protect, restrictTo } = require('../middleware/auth');
const AppError = require('../utils/appError');

const router = express.Router();

router.post('/register', async (req, res, next) => {
  try {
    const {
      username, email, password, realName, phone,
      role, department, zone, skills
    } = req.body;

    const existingUser = await User.findOne({
      $or: [{ username }, { email }, { phone }]
    });

    if (existingUser) {
      return next(new AppError('用户名、邮箱或手机号已存在', 400));
    }

    const user = new User({
      username,
      email,
      password,
      realName,
      phone,
      role: role || 'operator',
      department,
      zone,
      skills: skills || []
    });

    await user.save();

    const token = jwt.sign(
      { id: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    res.status(201).json({
      status: 'success',
      token,
      data: {
        user: {
          id: user._id,
          username: user.username,
          realName: user.realName,
          email: user.email,
          phone: user.phone,
          role: user.role,
          department: user.department
        }
      }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return next(new AppError('请提供用户名和密码', 400));
    }

    const user = await User.findOne({
      $or: [{ username }, { email: username }, { phone: username }]
    }).select('+password');

    if (!user || !(await user.comparePassword(password))) {
      return next(new AppError('用户名或密码错误', 401));
    }

    if (user.status !== 'active') {
      return next(new AppError('账号已被禁用，请联系管理员', 403));
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = jwt.sign(
      { id: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    res.status(200).json({
      status: 'success',
      token,
      data: {
        user: {
          id: user._id,
          username: user.username,
          realName: user.realName,
          email: user.email,
          phone: user.phone,
          role: user.role,
          department: user.department,
          zone: user.zone,
          avatar: user.avatar
        }
      }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/logout', protect, async (req, res, next) => {
  try {
    res.status(200).json({
      status: 'success',
      message: '登出成功'
    });
  } catch (error) {
    next(error);
  }
});

router.get('/me', protect, async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    
    res.status(200).json({
      status: 'success',
      data: {
        user: {
          id: user._id,
          username: user.username,
          realName: user.realName,
          email: user.email,
          phone: user.phone,
          role: user.role,
          department: user.department,
          zone: user.zone,
          skills: user.skills,
          avatar: user.avatar,
          lastLoginAt: user.lastLoginAt
        }
      }
    });
  } catch (error) {
    next(error);
  }
});

router.put('/change-password', protect, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return next(new AppError('请提供当前密码和新密码', 400));
    }

    const user = await User.findById(req.user._id).select('+password');

    if (!(await user.comparePassword(currentPassword))) {
      return next(new AppError('当前密码错误', 401));
    }

    user.password = newPassword;
    await user.save();

    res.status(200).json({
      status: 'success',
      message: '密码修改成功'
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
