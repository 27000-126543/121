const mongoose = require('mongoose');
const { WorkOrder, HiddenDanger, Hazard, WorkTeam, User, Alert } = require('../models');
const { generateWorkOrderId, generateDangerId, calculateDistance } = require('../utils/helpers');
const notificationService = require('./notificationService');
const { getWebSocket } = require('../sockets/websocket');
const logger = require('../utils/logger');

class InspectionService {
  async submitInspectionResult(workOrderId, inspectorId, inspectionData, photos) {
    const workOrder = await WorkOrder.findOne({ orderId: workOrderId });
    if (!workOrder) {
      throw new Error('Work order not found');
    }

    if (workOrder.assignedTo.toString() !== inspectorId.toString()) {
      throw new Error('Not authorized to submit inspection result for this work order');
    }

    workOrder.status = 'completed';
    workOrder.completedBy = inspectorId;
    workOrder.completedAt = new Date();
    workOrder.inspectionData = {
      ...inspectionData,
      description: inspectionData.description
    };

    if (photos && photos.length > 0) {
      workOrder.photos = photos.map(p => ({
        url: p.url,
        caption: p.caption,
        uploadedAt: new Date()
      }));
    }

    const isRealHazard = this.verifyHazard(workOrder, inspectionData);
    workOrder.inspectionData.isRealHazard = isRealHazard;
    workOrder.inspectionData.verificationResult = isRealHazard ? '确认真实隐患' : '排除误报';

    await workOrder.save();

    if (isRealHazard) {
      const hiddenDanger = await this.createHiddenDanger(workOrder, inspectionData, photos);
      workOrder.hiddenDangerId = hiddenDanger._id;
      await workOrder.save();

      const rectificationWorkOrder = await this.createRectificationWorkOrder(hiddenDanger);
      hiddenDanger.workOrderId = rectificationWorkOrder._id;
      await hiddenDanger.save();

      const ws = getWebSocket();
      ws.sendWorkOrderUpdate(workOrder, 'completed');
      ws.sendWorkOrderUpdate(rectificationWorkOrder, 'created');

      return { workOrder, hiddenDanger, rectificationWorkOrder, isRealHazard: true };
    }

    if (workOrder.alertId) {
      const alert = await Alert.findById(workOrder.alertId);
      if (alert) {
        alert.status = 'false_alarm';
        alert.resolvedBy = inspectorId;
        alert.resolvedAt = new Date();
        alert.resolution = '巡检确认，排除误报';
        await alert.save();

        const ws = getWebSocket();
        ws.sendAlert(alert, null);
      }
    }

    const ws = getWebSocket();
    ws.sendWorkOrderUpdate(workOrder, 'completed');

    return { workOrder, isRealHazard: false };
  }

  verifyHazard(workOrder, inspectionData) {
    if (inspectionData.isRealHazard !== undefined) {
      return inspectionData.isRealHazard;
    }

    let hazardScore = 0;

    if (workOrder.hazardId && inspectionData) {
      if (inspectionData.temperature !== undefined) {
        if (inspectionData.temperature > 60) hazardScore += 30;
        else if (inspectionData.temperature > 45) hazardScore += 15;
      }

      if (inspectionData.pressure !== undefined) {
        if (inspectionData.pressure > 1.6) hazardScore += 30;
        else if (inspectionData.pressure > 1.0) hazardScore += 15;
      }

      if (inspectionData.gasConcentration !== undefined) {
        if (inspectionData.gasConcentration > 50) hazardScore += 40;
        else if (inspectionData.gasConcentration > 25) hazardScore += 20;
      }

      if (inspectionData.description && inspectionData.description.length > 20) {
        const keywords = ['泄漏', '异味', '烟雾', '火花', '异常声音', '腐蚀', '变形', '裂缝'];
        for (const keyword of keywords) {
          if (inspectionData.description.includes(keyword)) {
            hazardScore += 20;
          }
        }
      }

      if (inspectionData.otherReadings) {
        for (const [key, value] of Object.entries(inspectionData.otherReadings)) {
          if (typeof value === 'number' && value > 0) {
            hazardScore += 5;
          }
        }
      }
    }

    return hazardScore >= 30;
  }

  async createHiddenDanger(workOrder, inspectionData, photos) {
    const hazard = await Hazard.findById(workOrder.hazardId);

    const severity = this.determineSeverity(inspectionData, hazard);
    const category = this.determineCategory(inspectionData);
    const type = this.determineType(workOrder, hazard);
    const requiredSkills = this.determineRequiredSkills(type, severity);

    const hiddenDanger = new HiddenDanger({
      dangerId: generateDangerId(),
      title: workOrder.title.replace('紧急巡检', '隐患确认'),
      description: inspectionData.description || workOrder.description,
      type,
      severity,
      category,
      source: 'inspection',
      foundBy: workOrder.assignedTo,
      foundAt: new Date(),
      location: workOrder.location,
      hazardId: workOrder.hazardId,
      inspectionData: {
        temperature: inspectionData.temperature,
        pressure: inspectionData.pressure,
        gasConcentration: inspectionData.gasConcentration,
        otherReadings: inspectionData.otherReadings
      },
      photos: photos ? photos.map(p => ({
        url: p.url,
        caption: p.caption,
        uploadedAt: new Date()
      })) : [],
      status: 'identified',
      requiredSkills,
      rectificationDeadline: this.calculateDeadline(category)
    });

    await hiddenDanger.save();
    logger.info(`Hidden danger ${hiddenDanger.dangerId} created: ${hiddenDanger.title}`);

    return hiddenDanger;
  }

  determineSeverity(inspectionData, hazard) {
    let score = 0;

    if (hazard) {
      const hazardLevelScore = { minor: 5, general: 15, greater: 30, major: 50 };
      score += hazardLevelScore[hazard.hazardLevel] || 10;
    }

    if (inspectionData.gasConcentration > 50) score += 40;
    else if (inspectionData.gasConcentration > 25) score += 25;

    if (inspectionData.temperature > 80) score += 35;
    else if (inspectionData.temperature > 60) score += 20;

    if (inspectionData.pressure > 2.0) score += 35;
    else if (inspectionData.pressure > 1.6) score += 20;

    if (score >= 70) return 'critical';
    if (score >= 50) return 'major';
    if (score >= 30) return 'general';
    return 'minor';
  }

  determineCategory(inspectionData) {
    if (inspectionData.immediate) return 'immediate';
    if (inspectionData.short_term) return 'short_term';
    return 'long_term';
  }

  determineType(workOrder, hazard) {
    if (hazard) {
      const props = hazard.materialProperties || {};
      if (props.flammable || props.explosive) return 'fire';
      if (props.toxic || props.corrosive) return 'chemical';
    }
    return 'equipment';
  }

  determineRequiredSkills(type, severity) {
    const skills = [];
    const typeSkills = {
      fire: ['fire_fighting'],
      chemical: ['hazmat', 'chemical'],
      electrical: ['electrical'],
      mechanical: ['mechanical'],
      equipment: ['mechanical']
    };

    if (typeSkills[type]) {
      skills.push(...typeSkills[type]);
    }

    if (severity === 'critical' || severity === 'major') {
      skills.push('first_aid', 'rescue');
    }

    return [...new Set(skills)];
  }

  calculateDeadline(category) {
    const now = new Date();
    switch (category) {
      case 'immediate':
        return new Date(now.getTime() + 24 * 60 * 60 * 1000);
      case 'short_term':
        return new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      case 'long_term':
        return new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      default:
        return new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    }
  }

  async createRectificationWorkOrder(hiddenDanger) {
    const matchedTeam = await this.matchWorkTeam(hiddenDanger);

    const priority = hiddenDanger.severity === 'critical' ? 'urgent' :
                     hiddenDanger.severity === 'major' ? 'high' :
                     hiddenDanger.severity === 'general' ? 'medium' : 'low';

    const workOrder = new WorkOrder({
      orderId: generateWorkOrderId(),
      type: 'rectification',
      priority,
      title: `隐患整改: ${hiddenDanger.title}`,
      description: hiddenDanger.description,
      hiddenDangerId: hiddenDanger._id,
      hazardId: hiddenDanger.hazardId,
      location: hiddenDanger.location,
      assignedTo: matchedTeam.leader,
      assignedTeam: matchedTeam._id,
      assignedAt: new Date(),
      dueDate: hiddenDanger.rectificationDeadline,
      requiredSkills: hiddenDanger.requiredSkills,
      status: 'assigned'
    });

    await workOrder.save();
    logger.info(`Rectification work order ${workOrder.orderId} created for team ${matchedTeam.name}`);

    const teamMembers = matchedTeam.members.map(m => m.userId);
    teamMembers.push(matchedTeam.leader);

    await notificationService.sendWorkOrderNotification(workOrder, teamMembers, 'created');

    hiddenDanger.status = 'rectifying';
    hiddenDanger.assignedTeam = matchedTeam._id;
    await hiddenDanger.save();

    return workOrder;
  }

  async matchWorkTeam(hiddenDanger) {
    const teams = await WorkTeam.find({
      status: 'active',
      availability: 'available'
    }).populate('leader', 'realName phone');

    if (teams.length === 0) {
      const defaultUser = await User.findOne({
        role: 'safety_manager',
        status: 'active'
      });
      if (!defaultUser) {
        throw new Error('No available work team or safety manager found');
      }
      return {
        _id: null,
        name: '应急小队',
        leader: defaultUser._id,
        members: []
      };
    }

    let bestMatch = null;
    let bestScore = -1;

    for (const team of teams) {
      let score = 0;

      const hasAllSkills = hiddenDanger.requiredSkills.every(skill =>
        team.skills.includes(skill)
      );
      if (hasAllSkills) score += 50;

      const matchingSkills = hiddenDanger.requiredSkills.filter(skill =>
        team.skills.includes(skill)
      ).length;
      score += matchingSkills * 15;

      if (hiddenDanger.location && hiddenDanger.location.coordinates) {
        const teamLeader = await User.findById(team.leader);
        if (teamLeader && teamLeader.location && teamLeader.location.coordinates) {
          const distance = calculateDistance(
            hiddenDanger.location.coordinates,
            teamLeader.location.coordinates
          );
          if (distance < 500) score += 30;
          else if (distance < 1000) score += 20;
          else if (distance < 2000) score += 10;
        }
      }

      if (team.type === hiddenDanger.type) score += 20;

      if (team.performanceScore) score += team.performanceScore / 10;

      if (score > bestScore) {
        bestScore = score;
        bestMatch = team;
      }
    }

    return bestMatch || teams[0];
  }

  async updateHiddenDangerStatus(dangerId, userId, status, updates = {}) {
    const hiddenDanger = await HiddenDanger.findOne({ dangerId });
    if (!hiddenDanger) {
      throw new Error('Hidden danger not found');
    }

    const validTransitions = {
      identified: ['verified', 'rejected'],
      verified: ['rectifying'],
      rectifying: ['rectified'],
      rectified: ['closed'],
      rejected: [],
      closed: []
    };

    if (!validTransitions[hiddenDanger.status].includes(status)) {
      throw new Error(`Invalid status transition from ${hiddenDanger.status} to ${status}`);
    }

    hiddenDanger.status = status;

    switch (status) {
      case 'verified':
        hiddenDanger.verifiedBy = userId;
        hiddenDanger.verifiedAt = new Date();
        hiddenDanger.verificationResult = updates.verificationResult || '已审核确认';
        break;
      case 'rectified':
        hiddenDanger.actualCompletionDate = new Date();
        hiddenDanger.effectivenessEvaluation = updates.effectivenessEvaluation;
        break;
      case 'closed':
        hiddenDanger.closedBy = userId;
        hiddenDanger.closedAt = new Date();
        hiddenDanger.recurrencePrevention = updates.recurrencePrevention;
        break;
      case 'rejected':
        hiddenDanger.verifiedBy = userId;
        hiddenDanger.verifiedAt = new Date();
        hiddenDanger.verificationResult = updates.verificationResult || '审核不通过';
        break;
    }

    if (updates.rootCause) hiddenDanger.rootCause = updates.rootCause;
    if (updates.impact) hiddenDanger.impact = updates.impact;
    if (updates.rectificationPlan) hiddenDanger.rectificationPlan = updates.rectificationPlan;
    if (updates.rectificationCost !== undefined) hiddenDanger.rectificationCost = updates.rectificationCost;

    await hiddenDanger.save();

    if (hiddenDanger.workOrderId) {
      const workOrder = await WorkOrder.findById(hiddenDanger.workOrderId);
      if (workOrder) {
        if (status === 'rectified') {
          workOrder.status = 'completed';
          workOrder.completedBy = userId;
          workOrder.completedAt = new Date();
          workOrder.resolution = updates.effectivenessEvaluation;
        } else if (status === 'closed') {
          workOrder.status = 'reviewed';
          workOrder.reviewedBy = userId;
          workOrder.reviewedAt = new Date();
        }
        await workOrder.save();

        const ws = getWebSocket();
        ws.sendWorkOrderUpdate(workOrder, 'updated');
      }
    }

    return hiddenDanger;
  }

  async getWorkOrders(options = {}) {
    const { page = 1, limit = 20, status, type, priority, assignedTo, assignedTeam, zone } = options;
    const query = {};

    if (status) query.status = status;
    if (type) query.type = type;
    if (priority) query.priority = priority;
    if (assignedTo) query.assignedTo = assignedTo;
    if (assignedTeam) query.assignedTeam = assignedTeam;
    if (zone) query['location.zone'] = zone;

    const workOrders = await WorkOrder.find(query)
      .sort({ priority: 1, dueDate: 1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('assignedTo assignedTeam', 'realName name role phone')
      .populate('hazardId hiddenDangerId alertId');

    const total = await WorkOrder.countDocuments(query);

    return {
      workOrders,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    };
  }

  async getHiddenDangers(options = {}) {
    const { page = 1, limit = 20, status, type, severity, zone, source } = options;
    const query = {};

    if (status) query.status = status;
    if (type) query.type = type;
    if (severity) query.severity = severity;
    if (zone) query['location.zone'] = zone;
    if (source) query.source = source;

    const hiddenDangers = await HiddenDanger.find(query)
      .sort({ severity: 1, rectificationDeadline: 1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('foundBy verifiedBy assignedTeam closedBy', 'realName role')
      .populate('hazardId workOrderId');

    const total = await HiddenDanger.countDocuments(query);

    return {
      hiddenDangers,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    };
  }

  async acceptWorkOrder(workOrderId, userId) {
    const workOrder = await WorkOrder.findOne({ orderId: workOrderId });
    if (!workOrder) {
      throw new Error('Work order not found');
    }

    if (workOrder.assignedTo.toString() !== userId.toString()) {
      throw new Error('Not authorized to accept this work order');
    }

    if (workOrder.status !== 'assigned') {
      throw new Error('Work order is not in assigned status');
    }

    workOrder.status = 'accepted';
    workOrder.acceptedBy = userId;
    workOrder.acceptedAt = new Date();
    await workOrder.save();

    const ws = getWebSocket();
    ws.sendWorkOrderUpdate(workOrder, 'updated');

    return workOrder;
  }

  async startWorkOrder(workOrderId, userId) {
    const workOrder = await WorkOrder.findOne({ orderId: workOrderId });
    if (!workOrder) {
      throw new Error('Work order not found');
    }

    if (workOrder.assignedTo.toString() !== userId.toString()) {
      throw new Error('Not authorized to process this work order');
    }

    if (workOrder.status !== 'accepted') {
      throw new Error('Work order must be accepted first');
    }

    workOrder.status = 'in_progress';
    await workOrder.save();

    const ws = getWebSocket();
    ws.sendWorkOrderUpdate(workOrder, 'updated');

    return workOrder;
  }

  async escalateWorkOrder(workOrderId, userId, reason) {
    const workOrder = await WorkOrder.findOne({ orderId: workOrderId });
    if (!workOrder) {
      throw new Error('Work order not found');
    }

    const higherAuthority = await User.findOne({
      role: { $in: ['admin', 'safety_manager'] },
      status: 'active'
    }).sort({ role: -1 });

    if (!higherAuthority) {
      throw new Error('No higher authority found');
    }

    workOrder.status = 'escalated';
    workOrder.escalatedTo = higherAuthority._id;
    workOrder.escalatedAt = new Date();
    workOrder.escalationReason = reason;
    workOrder.overdueCount = (workOrder.overdueCount || 0) + 1;
    await workOrder.save();

    await notificationService.sendWorkOrderNotification(workOrder, [higherAuthority._id], 'escalated');

    const ws = getWebSocket();
    ws.sendWorkOrderUpdate(workOrder, 'escalated');

    return workOrder;
  }

  async addWorkOrderComment(workOrderId, userId, content) {
    const workOrder = await WorkOrder.findOne({ orderId: workOrderId });
    if (!workOrder) {
      throw new Error('Work order not found');
    }

    workOrder.comments.push({
      userId,
      content,
      createdAt: new Date()
    });
    await workOrder.save();

    return workOrder;
  }

  async getWorkOrderStats(userId, role) {
    const baseQuery = {};
    if (role === 'inspector' || role === 'maintenance') {
      baseQuery.assignedTo = userId;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const stats = await WorkOrder.aggregate([
      { $match: baseQuery },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ]);

    const statsMap = stats.reduce((acc, s) => {
      acc[s._id] = s.count;
      return acc;
    }, {});

    const overdue = await WorkOrder.countDocuments({
      ...baseQuery,
      dueDate: { $lt: new Date() },
      status: { $nin: ['completed', 'reviewed', 'cancelled'] }
    });

    const todayCreated = await WorkOrder.countDocuments({
      ...baseQuery,
      createdAt: { $gte: today }
    });

    const typeStats = await WorkOrder.aggregate([
      { $match: baseQuery },
      {
        $group: {
          _id: '$type',
          count: { $sum: 1 }
        }
      }
    ]);

    return {
      total: await WorkOrder.countDocuments(baseQuery),
      byStatus: statsMap,
      overdue,
      todayCreated,
      byType: typeStats
    };
  }

  async getHiddenDangerStats(zone) {
    const query = {};
    if (zone) query['location.zone'] = zone;

    const stats = await HiddenDanger.aggregate([
      { $match: query },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ]);

    const statsMap = stats.reduce((acc, s) => {
      acc[s._id] = s.count;
      return acc;
    }, {});

    const bySeverity = await HiddenDanger.aggregate([
      { $match: query },
      {
        $group: {
          _id: '$severity',
          count: { $sum: 1 }
        }
      }
    ]);

    const byType = await HiddenDanger.aggregate([
      { $match: query },
      {
        $group: {
          _id: '$type',
          count: { $sum: 1 }
        }
      }
    ]);

    const overdue = await HiddenDanger.countDocuments({
      ...query,
      isOverdue: true,
      status: { $nin: ['rectified', 'closed', 'rejected'] }
    });

    const totalIdentified = await HiddenDanger.countDocuments(query);
    const totalRectified = await HiddenDanger.countDocuments({
      ...query,
      status: { $in: ['rectified', 'closed'] }
    });
    const rectificationRate = totalIdentified > 0 ? (totalRectified / totalIdentified * 100).toFixed(1) : 0;

    return {
      total: totalIdentified,
      byStatus: statsMap,
      bySeverity,
      byType,
      overdue,
      rectificationRate: parseFloat(rectificationRate)
    };
  }
}

module.exports = new InspectionService();
