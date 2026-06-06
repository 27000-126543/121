const mongoose = require('mongoose');
const { FireEquipment, WorkOrder, User, Alert } = require('../models');
const { generateEquipmentId, generateWorkOrderId, generateAlertId } = require('../utils/helpers');
const notificationService = require('./notificationService');
const { getWebSocket } = require('../sockets/websocket');
const logger = require('../utils/logger');

class FireEquipmentService {
  async addEquipment(equipmentData) {
    const {
      name, type, model, manufacturer, serialNumber,
      location, capacity, fireClass, pressure, weight,
      installationDate, manufactureDate, expiryDate,
      nextInspectionDate, assignedTo
    } = equipmentData;

    const equipment = new FireEquipment({
      equipmentId: generateEquipmentId(),
      name,
      type,
      model,
      manufacturer,
      serialNumber,
      location: {
        type: 'Point',
        coordinates: location.coordinates,
        address: location.address,
        zone: location.zone,
        building: location.building,
        floor: location.floor,
        room: location.room
      },
      capacity,
      fireClass: fireClass || [],
      pressure: pressure || { current: 1.2, min: 0.8, max: 1.5 },
      weight,
      installationDate: installationDate ? new Date(installationDate) : undefined,
      manufactureDate: manufactureDate ? new Date(manufactureDate) : undefined,
      expiryDate: new Date(expiryDate),
      nextInspectionDate: new Date(nextInspectionDate),
      status: 'normal',
      healthStatus: 100,
      assignedTo
    });

    await equipment.save();
    logger.info(`Fire equipment ${equipment.equipmentId} added: ${name}`);

    return equipment;
  }

  async updateEquipment(equipmentId, updates) {
    const equipment = await FireEquipment.findOne({ equipmentId });
    if (!equipment) {
      throw new Error('Equipment not found');
    }

    if (updates.location) {
      equipment.location = {
        ...equipment.location,
        ...updates.location
      };
    }

    if (updates.pressure !== undefined) {
      equipment.pressure.current = updates.pressure;
      this.calculateHealthStatus(equipment);
    }

    if (updates.expiryDate) {
      equipment.expiryDate = new Date(updates.expiryDate);
    }

    if (updates.nextInspectionDate) {
      equipment.nextInspectionDate = new Date(updates.nextInspectionDate);
    }

    if (updates.status) {
      equipment.status = updates.status;
    }

    if (updates.assignedTo) {
      equipment.assignedTo = updates.assignedTo;
    }

    if (updates.lastInspection) {
      equipment.lastInspection = {
        date: new Date(),
        inspector: updates.lastInspection.inspector,
        result: updates.lastInspection.result,
        comments: updates.lastInspection.comments,
        pressure: updates.lastInspection.pressure
      };

      equipment.inspectionHistory.push({
        date: new Date(),
        inspector: updates.lastInspection.inspectorName,
        result: updates.lastInspection.result,
        pressure: updates.lastInspection.pressure,
        comments: updates.lastInspection.comments
      });

      if (updates.lastInspection.result === 'pass') {
        equipment.nextInspectionDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      }

      this.calculateHealthStatus(equipment);
    }

    await equipment.save();

    return equipment;
  }

  calculateHealthStatus(equipment) {
    let health = 100;

    const now = new Date();
    const daysToExpiry = Math.ceil((equipment.expiryDate - now) / (1000 * 60 * 60 * 24));
    
    if (daysToExpiry <= 0) health = 0;
    else if (daysToExpiry < 30) health = 30;
    else if (daysToExpiry < 90) health = 60;
    else if (daysToExpiry < 180) health = 80;

    if (equipment.pressure && equipment.pressure.current < equipment.pressure.min) {
      health = Math.min(health, 40);
    } else if (equipment.pressure && equipment.pressure.current > equipment.pressure.max) {
      health = Math.min(health, 50);
    }

    if (equipment.status === 'faulty') health = Math.min(health, 20);
    if (equipment.status === 'maintenance') health = Math.min(health, 50);

    equipment.healthStatus = Math.max(0, Math.min(100, health));
    return equipment.healthStatus;
  }

  async recordInspection(equipmentId, inspectionData, inspectorId) {
    const equipment = await FireEquipment.findOne({ equipmentId });
    if (!equipment) {
      throw new Error('Equipment not found');
    }

    const { pressure, result, comments } = inspectionData;

    equipment.lastInspection = {
      date: new Date(),
      inspector: inspectorId,
      result,
      comments,
      pressure
    };

    equipment.inspectionHistory.push({
      date: new Date(),
      inspector: inspectorId.toString(),
      result,
      pressure,
      comments
    });

    if (pressure !== undefined) {
      equipment.pressure.current = pressure;
    }

    if (result === 'fail') {
      equipment.status = 'faulty';
      await this.createMaintenanceWorkOrder(equipment, 'pressure', `巡检不合格: ${comments || '压力异常'}`);
    } else if (result === 'needs_attention') {
      await this.createMaintenanceWorkOrder(equipment, 'maintenance', `巡检需要关注: ${comments || '需要维护'}`);
    }

    equipment.nextInspectionDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    this.calculateHealthStatus(equipment);

    await equipment.save();

    return equipment;
  }

  async createMaintenanceWorkOrder(equipment, type, reason) {
    const priority = type === 'replacement' ? 'high' : type === 'pressure' ? 'urgent' : 'medium';
    
    const maintenanceUsers = await User.find({
      role: 'maintenance',
      status: 'active'
    }).select('_id');

    const assignedTo = maintenanceUsers.length > 0 
      ? maintenanceUsers[Math.floor(Math.random() * maintenanceUsers.length)]._id
      : equipment.assignedTo;

    const workOrder = new WorkOrder({
      orderId: generateWorkOrderId(),
      type: type === 'replacement' ? 'equipment_replace' : 'maintenance',
      priority,
      title: `${type === 'replacement' ? '设备更换' : type === 'pressure' ? '紧急维修' : '设备维护'}: ${equipment.name}`,
      description: `${reason}，设备编号: ${equipment.equipmentId}`,
      equipmentId: equipment._id,
      location: equipment.location,
      assignedTo,
      assignedAt: new Date(),
      dueDate: new Date(Date.now() + (priority === 'urgent' ? 4 : priority === 'high' ? 24 : 72) * 60 * 60 * 1000),
      status: 'assigned'
    });

    await workOrder.save();
    logger.info(`Maintenance work order ${workOrder.orderId} created for equipment ${equipment.equipmentId}`);

    if (priority === 'urgent' || priority === 'high') {
      const alert = new Alert({
        alertId: generateAlertId(),
        type: 'equipment',
        level: priority === 'urgent' ? 'orange' : 'yellow',
        title: `消防设备${priority === 'urgent' ? '紧急' : ''}告警: ${equipment.name}`,
        description: reason,
        equipmentId: equipment._id,
        location: equipment.location,
        status: 'pending',
        workOrderId: workOrder._id,
        notifiedUsers: []
      });
      await alert.save();

      equipment.alerts.push(alert._id);
      equipment.status = 'faulty';
      
      const safetyManagers = await User.find({
        role: { $in: ['safety_manager', 'admin'] },
        status: 'active'
      }).select('_id');
      
      const recipientIds = safetyManagers.map(u => u._id);
      if (assignedTo) recipientIds.push(assignedTo);
      
      alert.notifiedUsers = recipientIds;
      await alert.save();
      
      await notificationService.sendAlertNotification(alert, recipientIds);
      
      const ws = getWebSocket();
      ws.sendAlert(alert, null);
    }

    equipment.maintenanceTasks.push(workOrder._id);
    await equipment.save();

    await notificationService.sendWorkOrderNotification(workOrder, [assignedTo], 'created');

    const ws = getWebSocket();
    ws.sendWorkOrderUpdate(workOrder, 'created');

    return workOrder;
  }

  async checkEquipmentStatus() {
    const now = new Date();
    const thirtyDays = 30 * 24 * 60 * 60 * 1000;
    const fifteenDays = 15 * 24 * 60 * 60 * 1000;

    const expiringEquipment = await FireEquipment.find({
      expiryDate: {
        $gte: now,
        $lte: new Date(now.getTime() + thirtyDays)
      },
      status: { $nin: ['expired', 'replaced', 'removed'] }
    });

    const lowPressureEquipment = await FireEquipment.find({
      'pressure.current': { $lt: 'pressure.min' },
      status: { $nin: ['expired', 'replaced', 'removed', 'maintenance'] }
    });

    const overdueInspection = await FireEquipment.find({
      nextInspectionDate: { $lt: now },
      status: { $nin: ['expired', 'replaced', 'removed', 'maintenance'] }
    });

    const workOrders = [];

    for (const equipment of expiringEquipment) {
      if (equipment.status !== 'expiring_soon' || !equipment.maintenanceTasks.some(
        t => t.status !== 'completed' && t.status !== 'reviewed'
      )) {
        const daysToExpiry = Math.ceil((equipment.expiryDate - now) / (1000 * 60 * 60 * 24));
        const wo = await this.createMaintenanceWorkOrder(
          equipment,
          'replacement',
          `设备即将过期，还剩 ${daysToExpiry} 天`
        );
        workOrders.push(wo);
      }
    }

    for (const equipment of lowPressureEquipment) {
      if (!equipment.maintenanceTasks.some(
        t => t.status !== 'completed' && t.status !== 'reviewed'
      )) {
        const wo = await this.createMaintenanceWorkOrder(
          equipment,
          'pressure',
          `设备压力过低: ${equipment.pressure.current}${equipment.pressure.unit}`
        );
        workOrders.push(wo);
      }
    }

    for (const equipment of overdueInspection) {
      if (!equipment.maintenanceTasks.some(
        t => t.status !== 'completed' && t.status !== 'reviewed'
      )) {
        const wo = await this.createMaintenanceWorkOrder(
          equipment,
          'maintenance',
          '设备巡检已过期，请及时巡检'
        );
        workOrders.push(wo);
      }
    }

    const expiredEquipment = await FireEquipment.find({
      expiryDate: { $lt: now },
      status: { $nin: ['expired', 'replaced', 'removed'] }
    });

    for (const equipment of expiredEquipment) {
      equipment.status = 'expired';
      await equipment.save();
      
      if (!equipment.maintenanceTasks.some(
        t => t.status !== 'completed' && t.status !== 'reviewed'
      )) {
        const wo = await this.createMaintenanceWorkOrder(
          equipment,
          'replacement',
          '设备已过期，需立即更换'
        );
        workOrders.push(wo);
      }
    }

    logger.info(`Equipment status check completed: ${expiringEquipment.length} expiring, ${lowPressureEquipment.length} low pressure, ${overdueInspection.length} overdue inspection, ${workOrders.length} work orders created`);

    return {
      expiring: expiringEquipment.length,
      lowPressure: lowPressureEquipment.length,
      overdueInspection: overdueInspection.length,
      expired: expiredEquipment.length,
      workOrdersCreated: workOrders.length
    };
  }

  async completeMaintenance(equipmentId, workOrderId, completionData, userId) {
    const equipment = await FireEquipment.findOne({ equipmentId });
    if (!equipment) {
      throw new Error('Equipment not found');
    }

    const workOrder = await WorkOrder.findOne({ orderId: workOrderId });
    if (!workOrder) {
      throw new Error('Work order not found');
    }

    const { result, newPressure, newExpiryDate } = completionData;

    workOrder.status = 'completed';
    workOrder.completedBy = userId;
    workOrder.completedAt = new Date();
    workOrder.resolution = result;
    await workOrder.save();

    equipment.maintenanceHistory.push({
      date: new Date(),
      type: workOrder.type,
      technician: userId.toString(),
      description: result,
      cost: completionData.cost
    });

    equipment.lastMaintenance = {
      date: new Date(),
      technician: userId,
      type: workOrder.type,
      partsReplaced: completionData.partsReplaced || [],
      cost: completionData.cost
    };

    if (newPressure !== undefined) {
      equipment.pressure.current = newPressure;
    }

    if (newExpiryDate) {
      equipment.expiryDate = new Date(newExpiryDate);
    }

    if (workOrder.type === 'equipment_replace') {
      equipment.status = 'replaced';
    } else {
      equipment.status = 'normal';
    }

    this.calculateHealthStatus(equipment);
    await equipment.save();

    const ws = getWebSocket();
    ws.sendWorkOrderUpdate(workOrder, 'completed');

    return { equipment, workOrder };
  }

  async getEquipment(options = {}) {
    const { page = 1, limit = 20, type, status, zone, healthStatus } = options;
    const query = {};

    if (type) query.type = type;
    if (status) query.status = status;
    if (zone) query['location.zone'] = zone;
    if (healthStatus !== undefined) query.healthStatus = { $lte: healthStatus };

    const equipment = await FireEquipment.find(query)
      .sort({ healthStatus: 1, expiryDate: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('assignedTo', 'realName phone role')
      .populate({
        path: 'maintenanceTasks',
        options: { limit: 5, sort: { createdAt: -1 } }
      });

    const total = await FireEquipment.countDocuments(query);

    return {
      equipment,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    };
  }

  async getEquipmentStats(zone) {
    const query = {};
    if (zone) query['location.zone'] = zone;

    const total = await FireEquipment.countDocuments(query);
    const normal = await FireEquipment.countDocuments({ ...query, status: 'normal' });
    const expiringSoon = await FireEquipment.countDocuments({ ...query, status: 'expiring_soon' });
    const expired = await FireEquipment.countDocuments({ ...query, status: 'expired' });
    const lowPressure = await FireEquipment.countDocuments({ ...query, status: 'low_pressure' });
    const faulty = await FireEquipment.countDocuments({ ...query, status: 'faulty' });
    const maintenance = await FireEquipment.countDocuments({ ...query, status: 'maintenance' });

    const byType = await FireEquipment.aggregate([
      { $match: query },
      {
        $group: {
          _id: '$type',
          total: { $sum: 1 },
          normal: { $sum: { $cond: [{ $eq: ['$status', 'normal'] }, 1, 0] } }
        }
      }
    ]);

    const avgHealth = await FireEquipment.aggregate([
      { $match: query },
      {
        $group: {
          _id: null,
          avgHealth: { $avg: '$healthStatus' }
        }
      }
    ]);

    return {
      total,
      normal,
      equipmentIntactRate: total > 0 ? (normal / total * 100).toFixed(1) : 0,
      expiringSoon,
      expired,
      lowPressure,
      faulty,
      maintenance,
      byType,
      avgHealth: avgHealth[0]?.avgHealth || 0
    };
  }

  async getEquipmentById(equipmentId) {
    return await FireEquipment.findOne({ equipmentId })
      .populate('assignedTo', 'realName phone role')
      .populate({
        path: 'maintenanceTasks',
        populate: { path: 'assignedTo', select: 'realName role' }
      });
  }
}

module.exports = new FireEquipmentService();
