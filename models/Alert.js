const mongoose = require('mongoose');

const alertSchema = new mongoose.Schema({
  alertId: {
    type: String,
    unique: true,
    required: true
  },
  type: {
    type: String,
    enum: ['sensor', 'personnel', 'vehicle', 'equipment', 'manual'],
    required: true
  },
  level: {
    type: String,
    enum: ['yellow', 'orange', 'red'],
    required: true
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'medium'
  },
  title: {
    type: String,
    required: true
  },
  description: String,
  hazardId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Hazard'
  },
  sensorId: String,
  personnelId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  vehicleId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vehicle'
  },
  equipmentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'FireEquipment'
  },
  location: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number]
    },
    address: String,
    zone: String
  },
  sensorData: {
    type: { type: String },
    value: Number,
    unit: String,
    threshold: Number
  },
  triggeredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  status: {
    type: String,
    enum: ['pending', 'acknowledged', 'processing', 'resolved', 'escalated', 'false_alarm'],
    default: 'pending'
  },
  acknowledgedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  acknowledgedAt: Date,
  resolvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  resolvedAt: Date,
  resolution: String,
  workOrderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkOrder'
  },
  controlSignals: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ControlSignal'
  }],
  escalatedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  escalatedAt: Date,
  escalationReason: String,
  responseTime: Number,
  resolutionTime: Number,
  notifiedUsers: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  attachments: [{
    type: String,
    url: String,
    name: String
  }],
  comments: [{
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    content: String,
    createdAt: {
      type: Date,
      default: Date.now
    }
  }]
}, {
  timestamps: true
});

alertSchema.index({ alertId: 1 });
alertSchema.index({ level: 1, createdAt: -1 });
alertSchema.index({ status: 1, createdAt: -1 });
alertSchema.index({ hazardId: 1, createdAt: -1 });
alertSchema.index({ location: '2dsphere' });

alertSchema.pre('save', function(next) {
  if (this.acknowledgedAt && this.createdAt) {
    this.responseTime = (this.acknowledgedAt - this.createdAt) / 1000;
  }
  if (this.resolvedAt && this.createdAt) {
    this.resolutionTime = (this.resolvedAt - this.createdAt) / 1000;
  }
  next();
});

module.exports = mongoose.model('Alert', alertSchema);
