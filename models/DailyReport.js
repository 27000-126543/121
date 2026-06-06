const mongoose = require('mongoose');

const dailyReportSchema = new mongoose.Schema({
  reportId: {
    type: String,
    unique: true,
    required: true
  },
  date: {
    type: Date,
    required: true,
    index: true
  },
  zone: {
    type: String,
    default: 'all'
  },
  summary: {
    totalAlerts: {
      type: Number,
      default: 0
    },
    yellowAlerts: {
      type: Number,
      default: 0
    },
    orangeAlerts: {
      type: Number,
      default: 0
    },
    redAlerts: {
      type: Number,
      default: 0
    },
    resolvedAlerts: {
      type: Number,
      default: 0
    },
    pendingAlerts: {
      type: Number,
      default: 0
    },
    avgResponseTime: {
      type: Number,
      default: 0
    },
    avgResolutionTime: {
      type: Number,
      default: 0
    }
  },
  alertStats: [{
    zone: String,
    total: Number,
    yellow: Number,
    orange: Number,
    red: Number,
    resolved: Number,
    pending: Number,
    avgResponseTime: Number,
    avgResolutionTime: Number
  }],
  hiddenDangerStats: {
    totalIdentified: {
      type: Number,
      default: 0
    },
    totalRectified: {
      type: Number,
      default: 0
    },
    rectificationRate: {
      type: Number,
      default: 0
    },
    overdue: {
      type: Number,
      default: 0
    },
    byType: [{
      type: String,
      count: Number
    }],
    bySeverity: [{
      severity: String,
      count: Number
    }]
  },
  inspectionStats: {
    totalInspections: {
      type: Number,
      default: 0
    },
    completedInspections: {
      type: Number,
      default: 0
    },
    inspectionCompletionRate: {
      type: Number,
      default: 0
    },
    pendingInspections: {
      type: Number,
      default: 0
    },
    inspectorsActive: {
      type: Number,
      default: 0
    }
  },
  equipmentStats: {
    totalEquipment: {
      type: Number,
      default: 0
    },
    normalEquipment: {
      type: Number,
      default: 0
    },
    equipmentIntactRate: {
      type: Number,
      default: 0
    },
    expiringSoon: {
      type: Number,
      default: 0
    },
    expired: {
      type: Number,
      default: 0
    },
    lowPressure: {
      type: Number,
      default: 0
    },
    maintenanceTasks: {
      type: Number,
      default: 0
    },
    byType: [{
      type: String,
      total: Number,
      normal: Number
    }]
  },
  personnelStats: {
    totalPersonnel: {
      type: Number,
      default: 0
    },
    onDuty: {
      type: Number,
      default: 0
    },
    personnelAlerts: {
      type: Number,
      default: 0
    },
    unauthorizedZoneAlerts: {
      type: Number,
      default: 0
    },
    stationaryTimeoutAlerts: {
      type: Number,
      default: 0
    }
  },
  vehicleStats: {
    totalReservations: {
      type: Number,
      default: 0
    },
    approvedReservations: {
      type: Number,
      default: 0
    },
    rejectedReservations: {
      type: Number,
      default: 0
    },
    vehiclesInPark: {
      type: Number,
      default: 0
    },
    violations: {
      type: Number,
      default: 0
    },
    speedingViolations: {
      type: Number,
      default: 0
    }
  },
  drillStats: {
    drillsScheduled: {
      type: Number,
      default: 0
    },
    drillsCompleted: {
      type: Number,
      default: 0
    },
    avgScore: {
      type: Number,
      default: 0
    }
  },
  workOrderStats: {
    totalCreated: {
      type: Number,
      default: 0
    },
    totalCompleted: {
      type: Number,
      default: 0
    },
    completionRate: {
      type: Number,
      default: 0
    },
    overdue: {
      type: Number,
      default: 0
    },
    byType: [{
      type: String,
      created: Number,
      completed: Number
    }]
  },
  safetyLevel: {
    type: String,
    enum: ['excellent', 'good', 'fair', 'poor', 'critical'],
    default: 'good'
  },
  safetyScore: {
    type: Number,
    min: 0,
    max: 100,
    default: 85
  },
  keyEvents: [{
    time: Date,
    type: String,
    description: String,
    level: String
  }],
  generatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  generatedAt: {
    type: Date,
    default: Date.now
  },
  status: {
    type: String,
    enum: ['draft', 'final', 'archived'],
    default: 'final'
  }
}, {
  timestamps: true
});

dailyReportSchema.index({ reportId: 1 });
dailyReportSchema.index({ date: -1, zone: 1 });
dailyReportSchema.index({ safetyScore: -1 });

module.exports = mongoose.model('DailyReport', dailyReportSchema);
