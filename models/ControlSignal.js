const mongoose = require('mongoose');

const controlSignalSchema = new mongoose.Schema({
  signalId: {
    type: String,
    unique: true,
    required: true
  },
  type: {
    type: String,
    enum: ['sprinkler_start', 'sprinkler_stop', 'valve_close', 'valve_open', 'exhaust_fan_start', 'exhaust_fan_stop', 'emergency_shutdown', 'alarm_activate', 'alarm_deactivate', 'door_lock', 'door_unlock', 'evacuation_broadcast'],
    required: true
  },
  hazardId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Hazard'
  },
  alertId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Alert'
  },
  deviceId: String,
  deviceName: String,
  triggeredBy: {
    type: String,
    enum: ['auto', 'manual'],
    required: true
  },
  triggeredByUser: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  reason: String,
  location: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: [Number],
    address: String,
    zone: String
  },
  parameters: {
    duration: Number,
    intensity: Number,
    targetValue: Number
  },
  status: {
    type: String,
    enum: ['pending', 'sent', 'executing', 'completed', 'failed', 'cancelled'],
    default: 'pending'
  },
  sentAt: Date,
  executedAt: Date,
  completedAt: Date,
  executionResult: String,
  feedback: {
    received: Boolean,
    success: Boolean,
    message: String,
    receivedAt: Date
  },
  responseTime: Number,
  executionTime: Number,
  affectedArea: String,
  relatedSignals: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ControlSignal'
  }],
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'high'
  },
  autoCancel: {
    type: Boolean,
    default: false
  },
  cancelCondition: String,
  cancelledBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  cancelledAt: Date,
  cancellationReason: String,
  logs: [{
    time: Date,
    status: String,
    message: String,
    operator: String
  }]
}, {
  timestamps: true
});

controlSignalSchema.index({ signalId: 1 });
controlSignalSchema.index({ type: 1, status: 1 });
controlSignalSchema.index({ hazardId: 1, createdAt: -1 });
controlSignalSchema.index({ alertId: 1 });
controlSignalSchema.index({ status: 1, createdAt: -1 });
controlSignalSchema.index({ location: '2dsphere' });

controlSignalSchema.pre('save', function(next) {
  if (this.executedAt && this.sentAt) {
    this.responseTime = (this.executedAt - this.sentAt) / 1000;
  }
  if (this.completedAt && this.executedAt) {
    this.executionTime = (this.completedAt - this.executedAt) / 1000;
  }
  next();
});

module.exports = mongoose.model('ControlSignal', controlSignalSchema);
