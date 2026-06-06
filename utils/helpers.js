const crypto = require('crypto');

const generateId = (prefix = '') => {
  const timestamp = Date.now().toString(36);
  const random = crypto.randomBytes(4).toString('hex');
  return `${prefix}${timestamp}${random}`.toUpperCase();
};

const generateAlertId = () => generateId('ALT');
const generateWorkOrderId = () => generateId('WO');
const generateDangerId = () => generateId('HD');
const generateReservationId = () => generateId('RES');
const generateEquipmentId = () => generateId('FE');
const generateDrillId = () => generateId('DRL');
const generateReportId = () => generateId('RPT');
const generateNotificationId = () => generateId('NOT');
const generateSignalId = () => generateId('SIG');
const generateZoneId = () => generateId('ZONE');
const generateTeamId = () => generateId('TEAM');

const calculateDistance = (coord1, coord2) => {
  const R = 6371000;
  const dLat = (coord2[1] - coord1[1]) * Math.PI / 180;
  const dLon = (coord2[0] - coord1[0]) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(coord1[1] * Math.PI / 180) * Math.cos(coord2[1] * Math.PI / 180) *
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
};

const pointInPolygon = (point, polygon) => {
  const x = point[0], y = point[1];
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0], yi = polygon[i][1];
    const xj = polygon[j][0], yj = polygon[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
};

const formatDuration = (seconds) => {
  if (seconds < 60) return `${seconds.toFixed(0)}秒`;
  if (seconds < 3600) return `${(seconds/60).toFixed(0)}分钟`;
  return `${(seconds/3600).toFixed(1)}小时`;
};

const calculateSafetyScore = (stats) => {
  let score = 100;
  
  if (stats.redAlerts > 0) score -= stats.redAlerts * 15;
  if (stats.orangeAlerts > 0) score -= stats.orangeAlerts * 8;
  if (stats.yellowAlerts > 0) score -= stats.yellowAlerts * 3;
  
  if (stats.avgResponseTime > 300) score -= 10;
  else if (stats.avgResponseTime > 120) score -= 5;
  
  if (stats.rectificationRate < 50) score -= 20;
  else if (stats.rectificationRate < 80) score -= 10;
  
  if (stats.inspectionCompletionRate < 70) score -= 15;
  else if (stats.inspectionCompletionRate < 90) score -= 5;
  
  if (stats.equipmentIntactRate < 80) score -= 15;
  else if (stats.equipmentIntactRate < 95) score -= 5;
  
  if (stats.overdueDangers > 0) score -= stats.overdueDangers * 5;
  if (stats.overdueOrders > 0) score -= stats.overdueOrders * 3;
  
  return Math.max(0, Math.min(100, score));
};

const getSafetyLevel = (score) => {
  if (score >= 90) return 'excellent';
  if (score >= 80) return 'good';
  if (score >= 70) return 'fair';
  if (score >= 60) return 'poor';
  return 'critical';
};

const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

const sendResponse = (res, data, message = 'success', code = 200) => {
  res.status(code).json({
    success: true,
    code: 'SUCCESS',
    message,
    data,
    timestamp: new Date().toISOString()
  });
};

module.exports = {
  generateId,
  generateAlertId,
  generateWorkOrderId,
  generateDangerId,
  generateReservationId,
  generateEquipmentId,
  generateDrillId,
  generateReportId,
  generateNotificationId,
  generateSignalId,
  generateZoneId,
  generateTeamId,
  calculateDistance,
  pointInPolygon,
  formatDuration,
  calculateSafetyScore,
  getSafetyLevel,
  asyncHandler,
  sendResponse
};
