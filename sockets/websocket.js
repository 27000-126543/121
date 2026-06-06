const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');
const { User } = require('../models');

class WebSocketService {
  constructor(server) {
    this.io = new Server(server, {
      cors: {
        origin: '*',
        methods: ['GET', 'POST']
      },
      pingTimeout: 60000,
      pingInterval: 25000
    });
    
    this.connectedUsers = new Map();
    this.userSockets = new Map();
    
    this.initialize();
  }

  initialize() {
    this.io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth.token || socket.handshake.headers['x-auth-token'];
        
        if (!token) {
          return next(new Error('Authentication error'));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.id).select('-password');
        
        if (!user || user.status !== 'active') {
          return next(new Error('User not authorized'));
        }

        socket.user = user;
        socket.userId = user._id.toString();
        socket.userRole = user.role;
        
        next();
      } catch (error) {
        logger.error('WebSocket authentication error:', error);
        next(new Error('Authentication error'));
      }
    });

    this.io.on('connection', (socket) => {
      this.handleConnection(socket);
    });
  }

  handleConnection(socket) {
    const userId = socket.userId;
    const userRole = socket.userRole;
    
    if (!this.connectedUsers.has(userId)) {
      this.connectedUsers.set(userId, {
        sockets: new Set(),
        user: socket.user,
        connectedAt: new Date()
      });
    }
    
    this.connectedUsers.get(userId).sockets.add(socket.id);
    this.userSockets.set(socket.id, userId);
    
    socket.join(`user:${userId}`);
    socket.join(`role:${userRole}`);
    socket.join('all_users');
    
    logger.info(`User ${userId} connected via WebSocket (${socket.id})`);
    
    socket.emit('connected', {
      status: 'connected',
      userId,
      timestamp: new Date().toISOString()
    });

    socket.on('subscribe', (channels) => {
      this.handleSubscribe(socket, channels);
    });

    socket.on('unsubscribe', (channels) => {
      this.handleUnsubscribe(socket, channels);
    });

    socket.on('location_update', (data) => {
      this.handleLocationUpdate(socket, data);
    });

    socket.on('sos', (data) => {
      this.handleSOS(socket, data);
    });

    socket.on('typing', (data) => {
      socket.broadcast.to(data.conversationId).emit('user_typing', {
        userId,
        isTyping: data.isTyping
      });
    });

    socket.on('disconnect', () => {
      this.handleDisconnect(socket);
    });

    socket.on('error', (error) => {
      logger.error(`WebSocket error for user ${userId}:`, error);
    });
  }

  handleSubscribe(socket, channels) {
    const channelList = Array.isArray(channels) ? channels : [channels];
    channelList.forEach(channel => {
      socket.join(`channel:${channel}`);
      logger.debug(`User ${socket.userId} subscribed to channel: ${channel}`);
    });
    socket.emit('subscribed', { channels: channelList });
  }

  handleUnsubscribe(socket, channels) {
    const channelList = Array.isArray(channels) ? channels : [channels];
    channelList.forEach(channel => {
      socket.leave(`channel:${channel}`);
      logger.debug(`User ${socket.userId} unsubscribed from channel: ${channel}`);
    });
    socket.emit('unsubscribed', { channels: channelList });
  }

  handleLocationUpdate(socket, data) {
    const userId = socket.userId;
    const location = {
      type: 'Point',
      coordinates: [data.longitude, data.latitude],
      timestamp: new Date()
    };
    
    this.io.to(`user:${userId}`).emit('location_updated', {
      userId,
      location,
      timestamp: new Date().toISOString()
    });
    
    this.io.to('safety_management').emit('personnel_location', {
      userId,
      location,
      user: socket.user
    });
  }

  handleSOS(socket, data) {
    const userId = socket.userId;
    
    this.broadcastToRole('safety_manager', 'sos_alert', {
      userId,
      user: socket.user,
      location: data.location,
      reason: data.reason,
      timestamp: new Date().toISOString()
    });
    
    this.sendToUser(userId, 'sos_acknowledged', {
      status: 'received',
      timestamp: new Date().toISOString()
    });
    
    logger.warn(`SOS alert from user ${userId}: ${data.reason}`);
  }

  handleDisconnect(socket) {
    const userId = this.userSockets.get(socket.id);
    
    if (userId && this.connectedUsers.has(userId)) {
      const userData = this.connectedUsers.get(userId);
      userData.sockets.delete(socket.id);
      
      if (userData.sockets.size === 0) {
        this.connectedUsers.delete(userId);
        logger.info(`User ${userId} disconnected from WebSocket`);
      }
    }
    
    this.userSockets.delete(socket.id);
  }

  sendToUser(userId, event, data) {
    this.io.to(`user:${userId}`).emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
    logger.debug(`Sent ${event} to user ${userId}`);
  }

  sendToRole(role, event, data) {
    this.io.to(`role:${role}`).emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
    logger.debug(`Sent ${event} to role ${role}`);
  }

  sendToChannel(channel, event, data) {
    this.io.to(`channel:${channel}`).emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
    logger.debug(`Sent ${event} to channel ${channel}`);
  }

  broadcastToRole(role, event, data) {
    this.io.to(`role:${role}`).emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
    logger.info(`Broadcast ${event} to role ${role}`);
  }

  broadcastToAll(event, data) {
    this.io.emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    });
    logger.info(`Broadcast ${event} to all users`);
  }

  sendAlert(alert, notification) {
    const eventData = {
      alert,
      notification,
      timestamp: new Date().toISOString()
    };
    
    this.sendToChannel('alerts', 'new_alert', eventData);
    this.sendToRole('safety_manager', 'new_alert', eventData);
    this.sendToRole('dispatcher', 'new_alert', eventData);
    
    if (alert.level === 'red') {
      this.broadcastToRole('admin', 'critical_alert', eventData);
    }
    
    if (notification && notification.recipients) {
      notification.recipients.forEach(recipient => {
        this.sendToUser(recipient.userId.toString(), 'personal_alert', eventData);
      });
    }
    
    logger.info(`Alert ${alert.alertId} broadcast via WebSocket`);
  }

  sendWorkOrderUpdate(workOrder, updateType = 'created') {
    const eventName = updateType === 'created' ? 'new_work_order' : 'work_order_updated';
    const eventData = {
      workOrder,
      updateType,
      timestamp: new Date().toISOString()
    };
    
    this.sendToChannel('work_orders', eventName, eventData);
    
    if (workOrder.assignedTo) {
      this.sendToUser(workOrder.assignedTo.toString(), eventName, eventData);
    }
    
    this.sendToRole('safety_manager', eventName, eventData);
    this.sendToRole('dispatcher', eventName, eventData);
    
    logger.info(`Work order ${workOrder.orderId} ${updateType} via WebSocket`);
  }

  sendPersonnelAlert(personnelAlert) {
    const eventData = {
      alert: personnelAlert,
      timestamp: new Date().toISOString()
    };
    
    this.sendToChannel('personnel_alerts', 'personnel_alert', eventData);
    this.sendToRole('safety_manager', 'personnel_alert', eventData);
    
    logger.info(`Personnel alert broadcast via WebSocket for user ${personnelAlert.userId}`);
  }

  sendDrillNotification(drill, notificationType = 'scheduled') {
    const eventName = `drill_${notificationType}`;
    const eventData = {
      drill,
      timestamp: new Date().toISOString()
    };
    
    this.sendToChannel('drills', eventName, eventData);
    
    if (drill.participants) {
      drill.participants.forEach(participant => {
        this.sendToUser(participant.userId.toString(), eventName, eventData);
      });
    }
    
    this.sendToRole('safety_manager', eventName, eventData);
    
    logger.info(`Drill ${drill.drillId} ${notificationType} notification sent via WebSocket`);
  }

  sendNotification(notification) {
    const eventData = {
      notification,
      timestamp: new Date().toISOString()
    };
    
    if (notification.recipients) {
      notification.recipients.forEach(recipient => {
        this.sendToUser(recipient.userId.toString(), 'new_notification', eventData);
      });
    }
    
    logger.info(`Notification ${notification.notificationId} sent via WebSocket`);
  }

  getConnectedUsers() {
    const users = [];
    this.connectedUsers.forEach((data, userId) => {
      users.push({
        userId,
        user: data.user,
        connectedAt: data.connectedAt,
        socketCount: data.sockets.size
      });
    });
    return users;
  }

  isUserConnected(userId) {
    return this.connectedUsers.has(userId);
  }

  disconnectUser(userId) {
    if (this.connectedUsers.has(userId)) {
      const userData = this.connectedUsers.get(userId);
      userData.sockets.forEach(socketId => {
        const socket = this.io.sockets.sockets.get(socketId);
        if (socket) {
          socket.disconnect(true);
        }
      });
      this.connectedUsers.delete(userId);
      logger.info(`User ${userId} forcefully disconnected`);
    }
  }
}

let instance = null;

const initWebSocket = (server) => {
  if (!instance) {
    instance = new WebSocketService(server);
  }
  return instance;
};

const getWebSocket = () => {
  if (!instance) {
    throw new Error('WebSocket not initialized');
  }
  return instance;
};

module.exports = { initWebSocket, getWebSocket };
