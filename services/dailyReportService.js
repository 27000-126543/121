const mongoose = require('mongoose');
const ExcelJS = require('exceljs');
const {
  DailyReport, Alert, WorkOrder, HiddenDanger,
  PersonnelLocation, FireEquipment, Vehicle, Drill,
  Zone, SensorData, User
} = require('../models');
const { generateReportId, calculateSafetyScore } = require('../utils/helpers');
const notificationService = require('./notificationService');
const { getWebSocket } = require('../sockets/websocket');
const logger = require('../utils/logger');

class DailyReportService {
  async generateDailyReport(date, zone) {
    const targetDate = date ? new Date(date) : new Date();
    targetDate.setHours(0, 0, 0, 0);
    
    const nextDay = new Date(targetDate);
    nextDay.setDate(nextDay.getDate() + 1);

    const existingReport = await DailyReport.findOne({
      reportDate: targetDate,
      ...(zone && { zone })
    });

    if (existingReport) {
      logger.info(`Daily report already exists for ${targetDate.toISOString().split('T')[0]}${zone ? ` in zone ${zone}` : ''}`);
      return existingReport;
    }

    const query = {
      createdAt: {
        $gte: targetDate,
        $lt: nextDay
      }
    };

    const zoneQuery = zone ? { ...query, 'location.zone': zone } : query;

    const alerts = await Alert.find(zoneQuery);
    const workOrders = await WorkOrder.find({
      ...query,
      ...(zone && { 'location.zone': zone })
    });
    const hiddenDangers = await HiddenDanger.find({
      ...query,
      ...(zone && { zone })
    });
    const personnelLocations = await PersonnelLocation.find({
      timestamp: {
        $gte: targetDate,
        $lt: nextDay
      },
      ...(zone && { zone })
    });
    const fireEquipment = await FireEquipment.find(zone ? { 'location.zone': zone } : {});
    const vehicles = await Vehicle.find(zoneQuery);
    const completedDrills = await Drill.find({
      actualEndTime: {
        $gte: targetDate,
        $lt: nextDay
      },
      status: 'completed',
      ...(zone && { zone })
    });
    const sensorDataPoints = await SensorData.find({
      timestamp: {
        $gte: targetDate,
        $lt: nextDay
      },
      ...(zone && { zone })
    });

    const alertStats = this.calculateAlertStats(alerts);
    const workOrderStats = this.calculateWorkOrderStats(workOrders);
    const hiddenDangerStats = this.calculateHiddenDangerStats(hiddenDangers);
    const personnelStats = this.calculatePersonnelStats(personnelLocations);
    const equipmentStats = this.calculateEquipmentStats(fireEquipment);
    const vehicleStats = this.calculateVehicleStats(vehicles);
    const drillStats = this.calculateDrillStats(completedDrills);
    const sensorStats = this.calculateSensorStats(sensorDataPoints);

    const safetyMetrics = {
      ...alertStats,
      ...workOrderStats,
      ...hiddenDangerStats,
      ...personnelStats,
      ...equipmentStats,
      ...vehicleStats,
      ...drillStats,
      ...sensorStats
    };

    const safetyScore = calculateSafetyScore(safetyMetrics);

    const report = new DailyReport({
      reportId: generateReportId(),
      reportDate: targetDate,
      zone,
      generatedAt: new Date(),
      period: {
        start: targetDate,
        end: nextDay
      },
      summary: {
        totalAlerts: alertStats.totalAlerts,
        totalWorkOrders: workOrderStats.totalWorkOrders,
        totalHiddenDangers: hiddenDangerStats.totalHiddenDangers,
        activePersonnel: personnelStats.uniquePersonnel,
        equipmentCount: equipmentStats.totalEquipment,
        vehiclesInPark: vehicleStats.inPark,
        completedDrills: drillStats.completed
      },
      alertStats,
      workOrderStats,
      hiddenDangerStats,
      personnelStats,
      equipmentStats,
      vehicleStats,
      drillStats,
      sensorStats,
      safetyScore,
      recommendations: this.generateRecommendations(safetyMetrics),
      status: 'draft'
    });

    await report.save();

    const safetyManagers = await User.find({
      role: { $in: ['safety_manager', 'admin'] },
      status: 'active'
    }).select('_id');

    for (const manager of safetyManagers) {
      await notificationService.createNotification({
        type: 'report',
        priority: safetyScore >= 90 ? 'low' : safetyScore >= 70 ? 'medium' : 'high',
        title: `每日安全报告已生成 - ${targetDate.toLocaleDateString('zh-CN')}`,
        content: `安全评分: ${safetyScore}分，告警: ${alertStats.totalAlerts}起，隐患: ${hiddenDangerStats.totalHiddenDangers}起`,
        relatedId: report._id,
        relatedType: 'DailyReport',
        recipients: [manager._id],
        channels: ['websocket', 'push', 'email']
      });
    }

    logger.info(`Daily report ${report.reportId} generated for ${targetDate.toISOString().split('T')[0]} with score ${safetyScore}`);

    return report;
  }

  calculateAlertStats(alerts) {
    const totalAlerts = alerts.length;
    const byLevel = { yellow: 0, orange: 0, red: 0 };
    const byType = {};
    let acknowledged = 0;
    let resolved = 0;
    let avgResponseTime = 0;
    let avgResolutionTime = 0;
    let maxResponseTime = 0;

    const acknowledgedAlerts = alerts.filter(a => a.acknowledgedAt);
    const resolvedAlerts = alerts.filter(a => a.resolvedAt);

    for (const alert of alerts) {
      if (alert.level) byLevel[alert.level] = (byLevel[alert.level] || 0) + 1;
      if (alert.type) byType[alert.type] = (byType[alert.type] || 0) + 1;
      if (alert.acknowledgedAt) acknowledged++;
      if (alert.resolvedAt) resolved++;
      
      if (alert.acknowledgedAt && alert.createdAt) {
        const responseTime = (alert.acknowledgedAt - alert.createdAt) / (1000 * 60);
        avgResponseTime += responseTime;
        maxResponseTime = Math.max(maxResponseTime, responseTime);
      }
      
      if (alert.resolvedAt && alert.createdAt) {
        const resolutionTime = (alert.resolvedAt - alert.createdAt) / (1000 * 60);
        avgResolutionTime += resolutionTime;
      }
    }

    return {
      totalAlerts,
      byLevel,
      byType,
      acknowledged,
      resolved,
      pending: totalAlerts - resolved,
      acknowledgmentRate: totalAlerts > 0 ? (acknowledged / totalAlerts * 100).toFixed(1) : 0,
      resolutionRate: totalAlerts > 0 ? (resolved / totalAlerts * 100).toFixed(1) : 0,
      avgResponseTime: acknowledgedAlerts.length > 0 ? (avgResponseTime / acknowledgedAlerts.length).toFixed(1) : 0,
      avgResolutionTime: resolvedAlerts.length > 0 ? (avgResolutionTime / resolvedAlerts.length).toFixed(1) : 0,
      maxResponseTime: maxResponseTime.toFixed(1)
    };
  }

  calculateWorkOrderStats(workOrders) {
    const totalWorkOrders = workOrders.length;
    const byType = {};
    const byPriority = { low: 0, medium: 0, high: 0, urgent: 0 };
    const byStatus = { assigned: 0, in_progress: 0, completed: 0, reviewed: 0, escalated: 0 };
    let completedOnTime = 0;
    let avgCompletionTime = 0;

    const completedOrders = workOrders.filter(o => o.status === 'completed' || o.status === 'reviewed');

    for (const order of workOrders) {
      if (order.type) byType[order.type] = (byType[order.type] || 0) + 1;
      if (order.priority) byPriority[order.priority] = (byPriority[order.priority] || 0) + 1;
      if (order.status) byStatus[order.status] = (byStatus[order.status] || 0) + 1;
      
      if (order.status === 'completed' || order.status === 'reviewed') {
        if (order.completedAt && order.dueDate) {
          if (order.completedAt <= order.dueDate) {
            completedOnTime++;
          }
        }
        if (order.completedAt && order.assignedAt) {
          avgCompletionTime += (order.completedAt - order.assignedAt) / (1000 * 60 * 60);
        }
      }
    }

    return {
      totalWorkOrders,
      byType,
      byPriority,
      byStatus,
      completed: byStatus.completed + byStatus.reviewed,
      pending: totalWorkOrders - (byStatus.completed + byStatus.reviewed),
      completionRate: totalWorkOrders > 0 ? ((byStatus.completed + byStatus.reviewed) / totalWorkOrders * 100).toFixed(1) : 0,
      onTimeCompletionRate: completedOrders.length > 0 ? (completedOnTime / completedOrders.length * 100).toFixed(1) : 0,
      avgCompletionTime: completedOrders.length > 0 ? (avgCompletionTime / completedOrders.length).toFixed(1) : 0
    };
  }

  calculateHiddenDangerStats(dangers) {
    const totalHiddenDangers = dangers.length;
    const byType = {};
    const bySeverity = { minor: 0, moderate: 0, major: 0, critical: 0 };
    const byStatus = { identified: 0, assigned: 0, rectifying: 0, verified: 0, closed: 0 };
    let rectified = 0;
    let avgRectificationTime = 0;

    const rectifiedDangers = dangers.filter(d => d.status === 'verified' || d.status === 'closed');

    for (const danger of dangers) {
      if (danger.type) byType[danger.type] = (byType[danger.type] || 0) + 1;
      if (danger.severity) bySeverity[danger.severity] = (bySeverity[danger.severity] || 0) + 1;
      if (danger.status) byStatus[danger.status] = (byStatus[danger.status] || 0) + 1;
      
      if (danger.status === 'verified' || danger.status === 'closed') {
        rectified++;
        if (danger.closedAt && danger.identifiedAt) {
          avgRectificationTime += (danger.closedAt - danger.identifiedAt) / (1000 * 60 * 60);
        }
      }
    }

    return {
      totalHiddenDangers,
      byType,
      bySeverity,
      byStatus,
      rectified,
      pending: totalHiddenDangers - rectified,
      rectificationRate: totalHiddenDangers > 0 ? (rectified / totalHiddenDangers * 100).toFixed(1) : 0,
      avgRectificationTime: rectifiedDangers.length > 0 ? (avgRectificationTime / rectifiedDangers.length).toFixed(1) : 0
    };
  }

  calculatePersonnelStats(locations) {
    const uniquePersonnel = new Set(locations.map(l => l.userId?.toString())).size;
    const byZone = {};
    let totalLocationUpdates = locations.length;
    let alerts = 0;
    let sosAlerts = 0;

    for (const loc of locations) {
      if (loc.zone) byZone[loc.zone] = (byZone[loc.zone] || 0) + 1;
      if (loc.isSOS) sosAlerts++;
      if (loc.alert) alerts++;
    }

    return {
      uniquePersonnel,
      totalLocationUpdates,
      byZone,
      alerts,
      sosAlerts,
      avgUpdatesPerPerson: uniquePersonnel > 0 ? (totalLocationUpdates / uniquePersonnel).toFixed(0) : 0
    };
  }

  calculateEquipmentStats(equipment) {
    const totalEquipment = equipment.length;
    const byType = {};
    const byStatus = {
      normal: 0,
      expiring_soon: 0,
      expired: 0,
      low_pressure: 0,
      faulty: 0,
      maintenance: 0,
      replaced: 0,
      removed: 0
    };
    let avgHealthStatus = 0;
    let normalEquipment = 0;

    for (const eq of equipment) {
      if (eq.type) byType[eq.type] = (byType[eq.type] || 0) + 1;
      if (eq.status) byStatus[eq.status] = (byStatus[eq.status] || 0) + 1;
      if (eq.healthStatus !== undefined) avgHealthStatus += eq.healthStatus;
      if (eq.status === 'normal') normalEquipment++;
    }

    return {
      totalEquipment,
      byType,
      byStatus,
      normalEquipment,
      equipmentIntactRate: totalEquipment > 0 ? (normalEquipment / totalEquipment * 100).toFixed(1) : 0,
      avgHealthStatus: totalEquipment > 0 ? (avgHealthStatus / totalEquipment).toFixed(1) : 0,
      needsAttention: byStatus.expiring_soon + byStatus.expired + byStatus.low_pressure + byStatus.faulty
    };
  }

  calculateVehicleStats(vehicles) {
    const reservations = vehicles.filter(v => v.createdAt);
    const totalReservations = reservations.length;
    const approved = reservations.filter(v => v.status === 'approved').length;
    const rejected = reservations.filter(v => v.status === 'rejected').length;
    const inPark = new Set(vehicles.filter(v => v.isInPark).map(v => v._id?.toString())).size;
    let violations = 0;
    let speedingViolations = 0;

    for (const vehicle of vehicles) {
      if (vehicle.violations) {
        violations += vehicle.violations.length;
        speedingViolations += vehicle.violations.filter(v => v.type === 'speeding').length;
      }
    }

    return {
      totalReservations,
      approved,
      rejected,
      pending: totalReservations - approved - rejected,
      approvalRate: totalReservations > 0 ? (approved / totalReservations * 100).toFixed(1) : 0,
      inPark,
      violations,
      speedingViolations
    };
  }

  calculateDrillStats(drills) {
    const completed = drills.length;
    const bySubject = {};
    let totalDuration = 0;
    let totalScore = 0;

    for (const drill of drills) {
      if (drill.subject) bySubject[drill.subject] = (bySubject[drill.subject] || 0) + 1;
      if (drill.evaluation?.duration) totalDuration += drill.evaluation.duration;
      if (drill.evaluation?.overallScore) totalScore += drill.evaluation.overallScore;
    }

    return {
      completed,
      bySubject,
      avgDuration: completed > 0 ? (totalDuration / completed / 60000).toFixed(1) : 0,
      avgScore: completed > 0 ? (totalScore / completed).toFixed(1) : 0
    };
  }

  calculateSensorStats(dataPoints) {
    const totalReadings = dataPoints.length;
    const bySensorType = {};
    const bySafetyLevel = { safe: 0, warning: 0, danger: 0, critical: 0 };
    let alertsTriggered = 0;
    let anomalies = 0;

    for (const data of dataPoints) {
      if (data.sensorType) bySensorType[data.sensorType] = (bySensorType[data.sensorType] || 0) + 1;
      if (data.safetyLevel) bySafetyLevel[data.safetyLevel] = (bySafetyLevel[data.safetyLevel] || 0) + 1;
      if (data.isAlert) alertsTriggered++;
      if (data.isAnomaly) anomalies++;
    }

    return {
      totalReadings,
      bySensorType,
      bySafetyLevel,
      alertsTriggered,
      anomalies,
      normalRate: totalReadings > 0 ? ((bySafetyLevel.safe || 0) / totalReadings * 100).toFixed(1) : 0
    };
  }

  generateRecommendations(stats) {
    const recommendations = [];

    if (parseFloat(stats.avgResponseTime) > 5) {
      recommendations.push({
        priority: 'high',
        category: 'alert_response',
        content: `告警响应时间过长（平均${stats.avgResponseTime}分钟），建议优化告警响应流程，确保5分钟内响应`
      });
    }

    if (parseFloat(stats.rectificationRate) < 80) {
      recommendations.push({
        priority: 'high',
        category: 'hazard_rectification',
        content: `隐患整改率偏低（${stats.rectificationRate}%），建议加强整改跟踪，确保整改闭环`
      });
    }

    if (parseFloat(stats.equipmentIntactRate) < 95) {
      recommendations.push({
        priority: 'high',
        category: 'equipment',
        content: `设备完好率不足（${stats.equipmentIntactRate}%），建议加强设备巡检和维护`
      });
    }

    if (stats.alerts && stats.alerts > 0) {
      recommendations.push({
        priority: 'medium',
        category: 'personnel_safety',
        content: `今日发生${stats.alerts}起人员安全告警，建议加强人员安全教育和区域管理`
      });
    }

    if (stats.violations && stats.violations > 0) {
      recommendations.push({
        priority: 'medium',
        category: 'vehicle_management',
        content: `今日记录${stats.violations}起车辆违规，建议加强园区车辆行驶管控`
      });
    }

    if (parseFloat(stats.onTimeCompletionRate) < 90) {
      recommendations.push({
        priority: 'medium',
        category: 'work_order',
        content: `工单按时完成率偏低（${stats.onTimeCompletionRate}%），建议优化工单分配和跟踪机制`
      });
    }

    if (stats.byLevel && (stats.byLevel.orange > 0 || stats.byLevel.red > 0)) {
      recommendations.push({
        priority: 'high',
        category: 'risk_management',
        content: `今日发生${stats.byLevel.orange || 0}起橙色告警和${stats.byLevel.red || 0}起红色告警，建议重点关注相关危险源`
      });
    }

    if (stats.completed === 0) {
      recommendations.push({
        priority: 'low',
        category: 'drill',
        content: '建议定期组织应急演练，提升应急处置能力'
      });
    }

    return recommendations;
  }

  async exportToExcel(reportId) {
    const report = await DailyReport.findOne({ reportId });
    if (!report) {
      throw new Error('Report not found');
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = '智慧化工园区安全管理系统';
    workbook.created = new Date();

    const summarySheet = workbook.addWorksheet('报告概览');
    this.buildSummarySheet(summarySheet, report);

    const alertSheet = workbook.addWorksheet('告警统计');
    this.buildAlertSheet(alertSheet, report);

    const workOrderSheet = workbook.addWorksheet('工单统计');
    this.buildWorkOrderSheet(workOrderSheet, report);

    const dangerSheet = workbook.addWorksheet('隐患统计');
    this.buildDangerSheet(dangerSheet, report);

    const equipmentSheet = workbook.addWorksheet('设备统计');
    this.buildEquipmentSheet(equipmentSheet, report);

    const personnelSheet = workbook.addWorksheet('人员统计');
    this.buildPersonnelSheet(personnelSheet, report);

    const vehicleSheet = workbook.addWorksheet('车辆统计');
    this.buildVehicleSheet(vehicleSheet, report);

    const drillSheet = workbook.addWorksheet('演练统计');
    this.buildDrillSheet(drillSheet, report);

    const recommendationSheet = workbook.addWorksheet('改进建议');
    this.buildRecommendationSheet(recommendationSheet, report);

    const buffer = await workbook.xlsx.writeBuffer();
    return buffer;
  }

  buildSummarySheet(sheet, report) {
    const dateStr = new Date(report.reportDate).toLocaleDateString('zh-CN');
    const zoneStr = report.zone || '全园区';

    sheet.columns = [
      { header: '指标', key: 'metric', width: 30 },
      { header: '数值', key: 'value', width: 50 }
    ];

    sheet.getRow(1).font = { bold: true, size: 14 };
    sheet.addRow({ metric: '智慧化工园区每日安全运营报告', value: '' });
    sheet.addRow({ metric: '报告日期', value: dateStr });
    sheet.addRow({ metric: '统计区域', value: zoneStr });
    sheet.addRow({ metric: '生成时间', value: new Date(report.generatedAt).toLocaleString('zh-CN') });
    sheet.addRow({ metric: '', value: '' });
    
    sheet.addRow({ metric: '安全评分', value: report.safetyScore + ' 分' }).font = { bold: true };
    sheet.addRow({ metric: '', value: '' });

    sheet.addRow({ metric: '【核心指标】', value: '' }).font = { bold: true };
    sheet.addRow({ metric: '告警总数', value: report.summary.totalAlerts + ' 起' });
    sheet.addRow({ metric: '隐患总数', value: report.summary.totalHiddenDangers + ' 起' });
    sheet.addRow({ metric: '工单总数', value: report.summary.totalWorkOrders + ' 个' });
    sheet.addRow({ metric: '活跃人员', value: report.summary.activePersonnel + ' 人' });
    sheet.addRow({ metric: '设备总数', value: report.summary.equipmentCount + ' 台' });
    sheet.addRow({ metric: '在园车辆', value: report.summary.vehiclesInPark + ' 辆' });
    sheet.addRow({ metric: '完成演练', value: report.summary.completedDrills + ' 次' });
    sheet.addRow({ metric: '', value: '' });

    sheet.addRow({ metric: '【关键比率】', value: '' }).font = { bold: true };
    sheet.addRow({ metric: '告警响应率', value: report.alertStats.acknowledgmentRate + '%' });
    sheet.addRow({ metric: '告警处置率', value: report.alertStats.resolutionRate + '%' });
    sheet.addRow({ metric: '隐患整改率', value: report.hiddenDangerStats.rectificationRate + '%' });
    sheet.addRow({ metric: '工单完成率', value: report.workOrderStats.completionRate + '%' });
    sheet.addRow({ metric: '设备完好率', value: report.equipmentStats.equipmentIntactRate + '%' });
    sheet.addRow({ metric: '工单按时完成率', value: report.workOrderStats.onTimeCompletionRate + '%' });
  }

  buildAlertSheet(sheet, report) {
    sheet.columns = [
      { header: '指标', key: 'metric', width: 25 },
      { header: '数值', key: 'value', width: 15 },
      { header: '说明', key: 'note', width: 40 }
    ];

    sheet.getRow(1).font = { bold: true, size: 12 };
    sheet.addRow({ metric: '告警统计', value: '', note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '告警总数', value: report.alertStats.totalAlerts, note: '' });
    sheet.addRow({ metric: '黄色预警', value: report.alertStats.byLevel.yellow || 0, note: '一般安全隐患' });
    sheet.addRow({ metric: '橙色预警', value: report.alertStats.byLevel.orange || 0, note: '较严重安全隐患' });
    sheet.addRow({ metric: '红色预警', value: report.alertStats.byLevel.red || 0, note: '严重安全隐患' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '已确认', value: report.alertStats.acknowledged, note: '' });
    sheet.addRow({ metric: '已处置', value: report.alertStats.resolved, note: '' });
    sheet.addRow({ metric: '待处理', value: report.alertStats.pending, note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '响应率', value: report.alertStats.acknowledgmentRate + '%', note: '' });
    sheet.addRow({ metric: '处置率', value: report.alertStats.resolutionRate + '%', note: '' });
    sheet.addRow({ metric: '平均响应时间', value: report.alertStats.avgResponseTime + ' 分钟', note: '从告警产生到确认的时间' });
    sheet.addRow({ metric: '平均处置时间', value: report.alertStats.avgResolutionTime + ' 分钟', note: '从告警产生到解决的时间' });
    sheet.addRow({ metric: '最大响应时间', value: report.alertStats.maxResponseTime + ' 分钟', note: '' });
  }

  buildWorkOrderSheet(sheet, report) {
    sheet.columns = [
      { header: '指标', key: 'metric', width: 25 },
      { header: '数值', key: 'value', width: 15 },
      { header: '说明', key: 'note', width: 40 }
    ];

    sheet.getRow(1).font = { bold: true, size: 12 };
    sheet.addRow({ metric: '工单统计', value: '', note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '工单总数', value: report.workOrderStats.totalWorkOrders, note: '' });
    sheet.addRow({ metric: '已完成', value: report.workOrderStats.completed, note: '' });
    sheet.addRow({ metric: '处理中', value: report.workOrderStats.byStatus.in_progress || 0, note: '' });
    sheet.addRow({ metric: '待处理', value: report.workOrderStats.pending, note: '' });
    sheet.addRow({ metric: '已升级', value: report.workOrderStats.byStatus.escalated || 0, note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '完成率', value: report.workOrderStats.completionRate + '%', note: '' });
    sheet.addRow({ metric: '按时完成率', value: report.workOrderStats.onTimeCompletionRate + '%', note: '' });
    sheet.addRow({ metric: '平均完成时间', value: report.workOrderStats.avgCompletionTime + ' 小时', note: '' });
  }

  buildDangerSheet(sheet, report) {
    sheet.columns = [
      { header: '指标', key: 'metric', width: 25 },
      { header: '数值', key: 'value', width: 15 },
      { header: '说明', key: 'note', width: 40 }
    ];

    sheet.getRow(1).font = { bold: true, size: 12 };
    sheet.addRow({ metric: '隐患统计', value: '', note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '隐患总数', value: report.hiddenDangerStats.totalHiddenDangers, note: '' });
    sheet.addRow({ metric: '一般隐患', value: report.hiddenDangerStats.bySeverity.minor || 0, note: '' });
    sheet.addRow({ metric: '较大隐患', value: report.hiddenDangerStats.bySeverity.moderate || 0, note: '' });
    sheet.addRow({ metric: '重大隐患', value: report.hiddenDangerStats.bySeverity.major || 0, note: '' });
    sheet.addRow({ metric: '特大隐患', value: report.hiddenDangerStats.bySeverity.critical || 0, note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '已整改', value: report.hiddenDangerStats.rectified, note: '' });
    sheet.addRow({ metric: '整改中', value: report.hiddenDangerStats.byStatus.rectifying || 0, note: '' });
    sheet.addRow({ metric: '待整改', value: report.hiddenDangerStats.pending, note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '整改率', value: report.hiddenDangerStats.rectificationRate + '%', note: '' });
    sheet.addRow({ metric: '平均整改时间', value: report.hiddenDangerStats.avgRectificationTime + ' 小时', note: '' });
  }

  buildEquipmentSheet(sheet, report) {
    sheet.columns = [
      { header: '指标', key: 'metric', width: 25 },
      { header: '数值', key: 'value', width: 15 },
      { header: '说明', key: 'note', width: 40 }
    ];

    sheet.getRow(1).font = { bold: true, size: 12 };
    sheet.addRow({ metric: '设备统计', value: '', note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '设备总数', value: report.equipmentStats.totalEquipment, note: '' });
    sheet.addRow({ metric: '正常', value: report.equipmentStats.byStatus.normal || 0, note: '' });
    sheet.addRow({ metric: '即将过期', value: report.equipmentStats.byStatus.expiring_soon || 0, note: '30天内过期' });
    sheet.addRow({ metric: '已过期', value: report.equipmentStats.byStatus.expired || 0, note: '' });
    sheet.addRow({ metric: '压力不足', value: report.equipmentStats.byStatus.low_pressure || 0, note: '' });
    sheet.addRow({ metric: '故障', value: report.equipmentStats.byStatus.faulty || 0, note: '' });
    sheet.addRow({ metric: '维护中', value: report.equipmentStats.byStatus.maintenance || 0, note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '设备完好率', value: report.equipmentStats.equipmentIntactRate + '%', note: '' });
    sheet.addRow({ metric: '平均健康度', value: report.equipmentStats.avgHealthStatus + '%', note: '' });
    sheet.addRow({ metric: '需要关注', value: report.equipmentStats.needsAttention, note: '' });
  }

  buildPersonnelSheet(sheet, report) {
    sheet.columns = [
      { header: '指标', key: 'metric', width: 25 },
      { header: '数值', key: 'value', width: 15 },
      { header: '说明', key: 'note', width: 40 }
    ];

    sheet.getRow(1).font = { bold: true, size: 12 };
    sheet.addRow({ metric: '人员统计', value: '', note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '活跃人员数', value: report.personnelStats.uniquePersonnel, note: '' });
    sheet.addRow({ metric: '位置更新次数', value: report.personnelStats.totalLocationUpdates, note: '' });
    sheet.addRow({ metric: '人均更新次数', value: report.personnelStats.avgUpdatesPerPerson, note: '' });
    sheet.addRow({ metric: '人员告警', value: report.personnelStats.alerts, note: '' });
    sheet.addRow({ metric: 'SOS呼救', value: report.personnelStats.sosAlerts, note: '' });
  }

  buildVehicleSheet(sheet, report) {
    sheet.columns = [
      { header: '指标', key: 'metric', width: 25 },
      { header: '数值', key: 'value', width: 15 },
      { header: '说明', key: 'note', width: 40 }
    ];

    sheet.getRow(1).font = { bold: true, size: 12 };
    sheet.addRow({ metric: '车辆统计', value: '', note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '预约总数', value: report.vehicleStats.totalReservations, note: '' });
    sheet.addRow({ metric: '已批准', value: report.vehicleStats.approved, note: '' });
    sheet.addRow({ metric: '已拒绝', value: report.vehicleStats.rejected, note: '' });
    sheet.addRow({ metric: '审批通过率', value: report.vehicleStats.approvalRate + '%', note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '在园车辆', value: report.vehicleStats.inPark, note: '' });
    sheet.addRow({ metric: '违规次数', value: report.vehicleStats.violations, note: '' });
    sheet.addRow({ metric: '超速违规', value: report.vehicleStats.speedingViolations, note: '' });
  }

  buildDrillSheet(sheet, report) {
    sheet.columns = [
      { header: '指标', key: 'metric', width: 25 },
      { header: '数值', key: 'value', width: 15 },
      { header: '说明', key: 'note', width: 40 }
    ];

    sheet.getRow(1).font = { bold: true, size: 12 };
    sheet.addRow({ metric: '演练统计', value: '', note: '' });
    sheet.addRow({ metric: '', value: '', note: '' });
    
    sheet.addRow({ metric: '完成演练次数', value: report.drillStats.completed, note: '' });
    sheet.addRow({ metric: '平均时长', value: report.drillStats.avgDuration + ' 分钟', note: '' });
    sheet.addRow({ metric: '平均评分', value: report.drillStats.avgScore + ' 分', note: '' });
  }

  buildRecommendationSheet(sheet, report) {
    sheet.columns = [
      { header: '优先级', key: 'priority', width: 12 },
      { header: '分类', key: 'category', width: 20 },
      { header: '建议内容', key: 'content', width: 68 }
    ];

    sheet.getRow(1).font = { bold: true, size: 12 };
    sheet.addRow({ priority: '优先级', category: '分类', content: '改进建议' });
    sheet.addRow({ priority: '', category: '', content: '' });

    for (const rec of report.recommendations) {
      const row = sheet.addRow({
        priority: rec.priority === 'high' ? '高' : rec.priority === 'medium' ? '中' : '低',
        category: rec.category,
        content: rec.content
      });
      
      if (rec.priority === 'high') {
        row.font = { color: { argb: 'FFFF0000' } };
      }
    }
  }

  async getReports(options = {}) {
    const { page = 1, limit = 20, zone, startDate, endDate } = options;
    const query = {};

    if (zone) query.zone = zone;
    if (startDate || endDate) {
      query.reportDate = {};
      if (startDate) query.reportDate.$gte = new Date(startDate);
      if (endDate) query.reportDate.$lte = new Date(endDate);
    }

    const reports = await DailyReport.find(query)
      .sort({ reportDate: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const total = await DailyReport.countDocuments(query);

    return {
      reports,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    };
  }

  async getReportById(reportId) {
    return await DailyReport.findOne({ reportId });
  }
}

module.exports = new DailyReportService();
