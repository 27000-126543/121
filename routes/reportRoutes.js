const express = require('express');
const { protect, restrictTo } = require('../middleware/auth');
const dailyReportService = require('../services/dailyReportService');
const AppError = require('../utils/appError');

const router = express.Router();

router.post('/generate', protect, restrictTo('admin', 'safety_manager'), async (req, res, next) => {
  try {
    const { date, zone } = req.body;
    
    const report = await dailyReportService.generateDailyReport(date, zone);

    res.status(201).json({
      status: 'success',
      data: { report }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/', protect, async (req, res, next) => {
  try {
    const { page = 1, limit = 20, zone, startDate, endDate } = req.query;
    
    const result = await dailyReportService.getReports({
      page: parseInt(page),
      limit: parseInt(limit),
      zone,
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

router.get('/:reportId', protect, async (req, res, next) => {
  try {
    const { reportId } = req.params;
    
    const report = await dailyReportService.getReportById(reportId);
    if (!report) {
      return next(new AppError('报告不存在', 404));
    }

    res.status(200).json({
      status: 'success',
      data: { report }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/:reportId/export', protect, async (req, res, next) => {
  try {
    const { reportId } = req.params;
    
    const buffer = await dailyReportService.exportToExcel(reportId);
    const report = await dailyReportService.getReportById(reportId);
    
    const filename = `安全运营报告_${new Date(report.reportDate).toLocaleDateString('zh-CN').replace(/\//g, '-')}${report.zone ? `_${report.zone}` : ''}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader('Content-Length', buffer.length);

    res.send(buffer);
  } catch (error) {
    next(error);
  }
});

router.get('/export/custom', protect, async (req, res, next) => {
  try {
    const { startDate, endDate, zone } = req.query;
    
    if (!startDate || !endDate) {
      return next(new AppError('请提供开始和结束日期', 400));
    }

    const reports = await dailyReportService.getReports({
      page: 1,
      limit: 1000,
      zone,
      startDate,
      endDate
    });

    const ExcelJS = require('exceljs');
    const workbook = new ExcelJS.Workbook();
    workbook.creator = '智慧化工园区安全管理系统';
    workbook.created = new Date();

    const summarySheet = workbook.addWorksheet('汇总统计');
    summarySheet.columns = [
      { header: '日期', key: 'date', width: 15 },
      { header: '区域', key: 'zone', width: 15 },
      { header: '安全评分', key: 'safetyScore', width: 12 },
      { header: '告警数', key: 'alerts', width: 10 },
      { header: '隐患数', key: 'dangers', width: 10 },
      { header: '告警响应率', key: 'ackRate', width: 14 },
      { header: '隐患整改率', key: 'rectRate', width: 14 },
      { header: '设备完好率', key: 'equipRate', width: 14 }
    ];

    summarySheet.getRow(1).font = { bold: true, size: 12 };

    for (const report of reports.reports) {
      summarySheet.addRow({
        date: new Date(report.reportDate).toLocaleDateString('zh-CN'),
        zone: report.zone || '全园区',
        safetyScore: report.safetyScore,
        alerts: report.summary.totalAlerts,
        dangers: report.summary.totalHiddenDangers,
        ackRate: report.alertStats.acknowledgmentRate + '%',
        rectRate: report.hiddenDangerStats.rectificationRate + '%',
        equipRate: report.equipmentStats.equipmentIntactRate + '%'
      });
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `安全运营报表_${startDate}_${endDate}${zone ? `_${zone}` : ''}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader('Content-Length', buffer.length);

    res.send(buffer);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
