const { Notification } = require('../models');
const { generateNotificationId } = require('../utils/helpers');
const { getWebSocket } = require('../sockets/websocket');
const logger = require('../utils/logger');

class NotificationService {
  async createNotification(options) {
    const {
      type,
      priority = 'medium',
      title,
      content,
      relatedId,
      relatedType,
      alertLevel,
      sender,
      recipients,
      channels = ['websocket'],
      actionRequired = false,
      actionUrl,
      data,
      location
    } = options;

    const notification = new Notification({
      notificationId: generateNotificationId(),
      type,
      priority,
      title,
      content,
      relatedId,
      relatedType,
      alertLevel,
      sender,
      recipients: recipients.map(userId => ({
        userId,
        read: false,
        pushSent: false,
        smsSent: false
      })),
      channels,
      status: 'pending',
      actionRequired,
      actionUrl,
      data,
      location
    });

    await notification.save();
    logger.info(`Notification ${notification.notificationId} created: ${title}`);
    
    this.sendNotification(notification);
    
    return notification;
  }

  async sendNotification(notification) {
    try {
      if (notification.channels.includes('websocket')) {
        const ws = getWebSocket();
        ws.sendNotification(notification);
      }

      notification.status = 'sent';
      notification.sentAt = new Date();
      await notification.save();
      
      if (notification.channels.includes('push')) {
        this.sendPushNotification(notification);
      }
      
      if (notification.channels.includes('sms')) {
        this.sendSMSNotification(notification);
      }
      
      logger.info(`Notification ${notification.notificationId} sent successfully`);
    } catch (error) {
      logger.error(`Failed to send notification ${notification.notificationId}:`, error);
      notification.status = 'failed';
      await notification.save();
    }
  }

  async sendPushNotification(notification) {
    logger.debug(`Sending push notification to ${notification.recipients.length} users`);
    notification.recipients.forEach(recipient => {
      recipient.pushSent = true;
      recipient.pushResult = 'success';
    });
  }

  async sendSMSNotification(notification) {
    logger.debug(`Sending SMS notification to ${notification.recipients.length} users`);
    notification.recipients.forEach(recipient => {
      recipient.smsSent = true;
      recipient.smsResult = 'success';
    });
  }

  async markAsRead(notificationId, userId) {
    const notification = await Notification.findOne({ notificationId });
    if (!notification) {
      await notification.markAsRead(userId);
      return notification;
    }
    return null;
  }

  async markAllAsRead(userId) {
    const result = await Notification.updateMany(
      { 'recipients.userId': userId, 'recipients.read': false },
      {
        $set: {
          'recipients.$[elem].read': true,
          'recipients.$[elem].readAt': new Date()
        }
      },
      {
        arrayFilters: [{ 'elem.userId': userId }]
      }
    );
    return result;
  }

  async getUserNotifications(userId, options = {}) {
    const page = options.page || 1;
    const limit = options.limit || 20;
    const read = options.read;
    const type = options.type;
    
    const query = {
      'recipients.userId': userId
    };
    
    if (read !== undefined) {
      query['recipients.read'] = read;
    }
    
    if (type) {
      query.type = type;
    }
    
    const notifications = await Notification.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('sender', 'realName role');
    
    const total = await Notification.countDocuments(query);
    
    return {
      notifications,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    };
  }

  async getUnreadCount(userId) {
    const count = await Notification.countDocuments({
      'recipients.userId': userId,
      'recipients.read': false
    });
    return count;
  }

  async sendAlertNotification(alert, recipients) {
    const levelText = { yellow: '黄色', orange: '橙色', red: '红色' };
    
    return this.createNotification({
      type: 'alert',
      priority: alert.level === 'red' ? 'urgent' : alert.level === 'orange' ? 'high' : 'medium',
      title: `${levelText[alert.level]}预警: ${alert.title}`,
      content: alert.description || '请及时处理',
      relatedId: alert._id,
      relatedType: 'Alert',
      alertLevel: alert.level,
      recipients,
      channels: ['websocket', 'push'],
      actionRequired: true,
      actionUrl: `/alerts/${alert.alertId}`,
      data: { alertId: alert.alertId },
      location: alert.location
    });
  }

  async sendWorkOrderNotification(workOrder, recipients, updateType = 'created') {
    const priorityText = { low: '低', medium: '中', high: '高', urgent: '紧急' };
    const actionText = updateType === 'created' ? '新工单' : '工单更新';
    
    return this.createNotification({
      type: 'work_order',
      priority: workOrder.priority === 'urgent' ? 'urgent' : workOrder.priority,
      title: `[${priorityText[workOrder.priority]}]${actionText}: ${workOrder.title}`,
      content: workOrder.description || '请及时处理',
      relatedId: workOrder._id,
      relatedType: 'WorkOrder',
      recipients,
      channels: ['websocket', 'push'],
      actionRequired: true,
      actionUrl: `/work-orders/${workOrder.orderId}`,
      data: { orderId: workOrder.orderId, updateType },
      location: workOrder.location
    });
  }

  async sendPersonnelAlertNotification(alert, recipients) {
    return this.createNotification({
      type: 'personnel',
      priority: 'high',
      title: '人员安全告警',
      content: alert.description,
      relatedId: alert._id,
      relatedType: 'PersonnelAlert',
      recipients,
      channels: ['websocket', 'push', 'sms'],
      actionRequired: true,
      data: { alertType: alert.alertStatus },
      location: alert.location
    });
  }

  async sendDrillNotification(drill, recipients, notificationType = 'scheduled') {
    const typeText = { fire: '消防', chemical_leak: '化学品泄漏', explosion: '爆炸', evacuation: '疏散', first_aid: '急救', rescue: '救援', comprehensive: '综合' };
    const actionText = notificationType === 'scheduled' ? '计划' : notificationType === 'started' ? '开始' : '完成';
    
    return this.createNotification({
      type: 'drill',
      priority: 'medium',
      title: `应急演练${actionText}: ${typeText[drill.type]} - ${drill.name}`,
      content: `演练时间: ${drill.schedule.plannedStart}`,
      relatedId: drill._id,
      relatedType: 'Drill',
      recipients,
      channels: ['websocket', 'push'],
      actionRequired: notificationType === 'scheduled' || notificationType === 'started',
      actionUrl: `/drills/${drill.drillId}`,
      data: { drillId: drill.drillId, notificationType }
    });
  }

  async sendSystemNotification(title, content, recipients, priority = 'medium') {
    return this.createNotification({
      type: 'system',
      priority,
      title,
      content,
      recipients,
      channels: ['websocket', 'push']
    });
  }

  async sendReportNotification(report, recipients) {
    return this.createNotification({
      type: 'report',
      priority: 'medium',
      title: `安全运营日报已生成: ${report.date}`,
      content: `安全评分: ${report.safetyScore}分 (${report.safetyLevel})`,
      relatedId: report._id,
      relatedType: 'DailyReport',
      recipients,
      channels: ['websocket'],
      actionRequired: false,
      actionUrl: `/reports/${report.reportId}`,
      data: { reportId: report.reportId }
    });
  }
}

module.exports = new NotificationService();
