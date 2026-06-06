const cron = require('node-cron');
const mongoose = require('mongoose');
const { Zone } = require('../models');
const dailyReportService = require('./dailyReportService');
const fireEquipmentService = require('./fireEquipmentService');
const logger = require('../utils/logger');

class SchedulerService {
  constructor() {
    this.tasks = [];
    this.isRunning = false;
  }

  async init() {
    if (this.isRunning) {
      logger.info('Scheduler already running');
      return;
    }

    logger.info('Starting scheduled tasks...');

    const dailyTask = cron.schedule('0 0 0 * * *', async () => {
      logger.info('Running daily scheduled tasks at midnight...');
      try {
        await this.runDailyTasks();
        logger.info('Daily scheduled tasks completed successfully');
      } catch (error) {
        logger.error('Daily scheduled tasks failed:', error);
      }
    }, {
      scheduled: true,
      timezone: 'Asia/Shanghai'
    });
    this.tasks.push({ name: 'daily-tasks', task: dailyTask });

    const equipmentCheckTask = cron.schedule('0 0 9 * * *', async () => {
      logger.info('Running daily equipment status check...');
      try {
        const result = await fireEquipmentService.checkEquipmentStatus();
        logger.info(`Equipment status check completed: ${JSON.stringify(result)}`);
      } catch (error) {
        logger.error('Equipment status check failed:', error);
      }
    }, {
      scheduled: true,
      timezone: 'Asia/Shanghai'
    });
    this.tasks.push({ name: 'equipment-check', task: equipmentCheckTask });

    const overdueWorkOrderTask = cron.schedule('0 */30 * * * *', async () => {
      logger.info('Running overdue work order check...');
      try {
        await this.checkOverdueWorkOrders();
      } catch (error) {
        logger.error('Overdue work order check failed:', error);
      }
    }, {
      scheduled: true,
      timezone: 'Asia/Shanghai'
    });
    this.tasks.push({ name: 'overdue-workorders', task: overdueWorkOrderTask });

    const stationaryTimeoutTask = cron.schedule('*/5 * * * *', async () => {
      logger.info('Running stationary personnel timeout check...');
      try {
        await this.checkStationaryPersonnel();
      } catch (error) {
        logger.error('Stationary personnel check failed:', error);
      }
    }, {
      scheduled: true,
      timezone: 'Asia/Shanghai'
    });
    this.tasks.push({ name: 'stationary-personnel', task: stationaryTimeoutTask });

    this.isRunning = true;
    logger.info(`Scheduler initialized with ${this.tasks.length} tasks`);
  }

  async runDailyTasks() {
    const zones = await Zone.find({ status: 'active' });
    const zoneIds = [null, ...zones.map(z => z._id.toString())];
    
    for (const zoneId of zoneIds) {
      try {
        const report = await dailyReportService.generateDailyReport(null, zoneId);
        logger.info(`Daily report generated: ${report.reportId} ${zoneId ? `for zone ${zoneId}` : 'for all zones'}`);
      } catch (error) {
        logger.error(`Failed to generate daily report for zone ${zoneId}:`, error);
      }
    }

    logger.info('Daily tasks completed');
  }

  async checkOverdueWorkOrders() {
    const { WorkOrder } = require('../models');
    const notificationService = require('./notificationService');
    const { getWebSocket } = require('../sockets/websocket');

    const now = new Date();
    const tenMinutesAgo = new Date(now.getTime() - 10 * 60 * 1000);

    const overdueOrders = await WorkOrder.find({
      status: { $in: ['assigned', 'in_progress'] },
      dueDate: { $lt: now },
      lastEscalatedAt: { $not: { $gte: tenMinutesAgo } },
      escalationLevel: { $lt: 3 }
    }).populate('assignedTo', 'realName phone role supervisor');

    for (const order of overdueOrders) {
      try {
        if (!order.escalationLevel || order.escalationLevel < 3) {
          order.escalationLevel = (order.escalationLevel || 0) + 1;
          order.lastEscalatedAt = now;
          
          if (order.escalationLevel === 1) {
            order.status = 'escalated';
            await order.save();
            
            if (order.assignedTo && order.assignedTo.supervisor) {
              await notificationService.createNotification({
                type: 'workorder',
                priority: 'high',
                title: '工单超时提醒',
                content: `工单"${order.title}"已超时未处理，请关注`,
                relatedId: order._id,
                relatedType: 'WorkOrder',
                recipients: [order.assignedTo.supervisor],
                channels: ['websocket', 'push', 'sms']
              });

              const ws = getWebSocket();
              ws.sendWorkOrderUpdate(order, 'escalated');

              logger.info(`Work order ${order.orderId} escalated to supervisor`);
            }
          } else if (order.escalationLevel >= 2) {
            const { User } = require('../models');
            const safetyManagers = await User.find({
              role: { $in: ['safety_manager', 'admin'] },
              status: 'active'
            }).select('_id');

            const recipientIds = safetyManagers.map(u => u._id);
            if (order.assignedTo && order.assignedTo.supervisor) {
              recipientIds.push(order.assignedTo.supervisor);
            }

            await notificationService.createNotification({
              type: 'workorder',
              priority: 'urgent',
              title: '工单严重超时告警',
              content: `工单"${order.title}"已严重超时${order.escalationLevel}次，请立即处理！`,
              relatedId: order._id,
              relatedType: 'WorkOrder',
              recipients: recipientIds,
              channels: ['websocket', 'push', 'sms'],
              alertLevel: 'orange'
            });

            const ws = getWebSocket();
            ws.sendWorkOrderUpdate(order, 'escalated_critical');

            logger.warn(`Work order ${order.orderId} escalated to safety managers, level ${order.escalationLevel}`);
          }

          await order.save();
        }
      } catch (error) {
        logger.error(`Failed to escalate work order ${order.orderId}:`, error);
      }
    }

    if (overdueOrders.length > 0) {
      logger.info(`Escalated ${overdueOrders.length} overdue work orders`);
    }
  }

  async checkStationaryPersonnel() {
    const { PersonnelLocation, User, Alert } = require('../models');
    const notificationService = require('./notificationService');
    const { getWebSocket } = require('../sockets/websocket');
    const { generateAlertId } = require('../utils/helpers');

    const STATIONARY_THRESHOLD = parseInt(process.env.STATIONARY_TIMEOUT_MINUTES || '10') * 60 * 1000;
    const now = new Date();
    const thresholdTime = new Date(now.getTime() - STATIONARY_THRESHOLD);

    const activePersonnel = await PersonnelLocation.aggregate([
      {
        $match: {
          timestamp: { $gte: thresholdTime },
          isActive: true
        }
      },
      {
        $group: {
          _id: '$userId',
          locations: { $push: '$$ROOT' },
          latest: { $last: '$$ROOT' }
        }
      }
    ]);

    for (const personnel of activePersonnel) {
      try {
        const { locations, latest } = personnel;
        if (locations.length < 2) continue;

        let isStationary = true;
        const firstLocation = locations[0];
        const lastLocation = locations[locations.length - 1];

        const distance = this.calculateDistance(
          firstLocation.location.coordinates,
          lastLocation.location.coordinates
        );

        if (distance > 5) {
          isStationary = false;
        }

        const timeDiff = lastLocation.timestamp - firstLocation.timestamp;

        if (isStationary && timeDiff >= STATIONARY_THRESHOLD) {
          const existingAlert = await Alert.findOne({
            userId: personnel._id,
            type: 'personnel',
            subType: 'stationary_timeout',
            status: { $in: ['pending', 'acknowledged'] },
            createdAt: { $gte: thresholdTime }
          });

          if (!existingAlert) {
            const user = await User.findById(personnel._id).select('realName phone role zone');
            if (!user) continue;

            const alert = new Alert({
              alertId: generateAlertId(),
              type: 'personnel',
              subType: 'stationary_timeout',
              level: 'orange',
              title: '人员静止超时告警',
              description: `${user.realName} 在位置静止超过 ${STATIONARY_THRESHOLD / 60000} 分钟，可能发生意外`,
              userId: personnel._id,
              userName: user.realName,
              location: latest.location,
              zone: latest.zone,
              status: 'pending',
              notifiedUsers: []
            });

            const safetyManagers = await User.find({
              role: { $in: ['safety_manager', 'admin'] },
              status: 'active',
              ...(latest.zone && { zone: latest.zone })
            }).select('_id');

            const recipientIds = safetyManagers.map(u => u._id);
            if (user.supervisor) recipientIds.push(user.supervisor);

            alert.notifiedUsers = recipientIds;
            await alert.save();

            for (const recipientId of recipientIds) {
              await notificationService.createNotification({
                type: 'alert',
                priority: 'high',
                title: '人员静止超时告警',
                content: `${user.realName} 静止超过 ${STATIONARY_THRESHOLD / 60000} 分钟，请立即确认！位置: ${latest.location.coordinates.join(', ')}`,
                relatedId: alert._id,
                relatedType: 'Alert',
                recipients: [recipientId],
                channels: ['websocket', 'push', 'sms'],
                alertLevel: 'orange'
              });
            }

            const ws = getWebSocket();
            ws.sendPersonnelAlert(alert);
            ws.broadcastEvacuation(latest.location.coordinates, 500, `附近人员请注意: ${user.realName} 静止超时，可能需要帮助`);

            logger.warn(`Stationary timeout alert created for user ${user.realName} (${personnel._id})`);
          }
        }
      } catch (error) {
        logger.error(`Failed to check stationary status for user ${personnel._id}:`, error);
      }
    }
  }

  calculateDistance(coord1, coord2) {
    if (!coord1 || !coord2 || coord1.length < 2 || coord2.length < 2) return Infinity;
    
    const [lon1, lat1] = coord1;
    const [lon2, lat2] = coord2;
    
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  stop() {
    for (const { name, task } of this.tasks) {
      task.stop();
      logger.info(`Stopped task: ${name}`);
    }
    this.tasks = [];
    this.isRunning = false;
    logger.info('Scheduler stopped');
  }
}

module.exports = new SchedulerService();
