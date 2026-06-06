const mongoose = require('mongoose');

const hiddenDangerSchema = new mongoose.Schema({
  dangerId: {
    type: String,
    unique: true,
    required: true
  },
  title: {
    type: String,
    required: true
  },
  description: String,
  type: {
    type: String,
    enum: ['equipment', 'process', 'management', 'environment', 'fire', 'electrical', 'mechanical', 'chemical'],
    required: true
  },
  severity: {
    type: String,
    enum: ['minor', 'general', 'major', 'critical'],
    required: true
  },
  category: {
    type: String,
    enum: ['immediate', 'short_term', 'long_term'],
    required: true
  },
  source: {
    type: String,
    enum: ['inspection', 'alert', 'drill', 'audit', 'report'],
    required: true
  },
  foundBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  foundAt: {
    type: Date,
    default: Date.now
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
  hazardId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Hazard'
  },
  inspectionData: {
    temperature: Number,
    pressure: Number,
    gasConcentration: Number,
    otherReadings: mongoose.Schema.Types.Mixed
  },
  photos: [{
    url: String,
    caption: String,
    uploadedAt: Date
  }],
  rootCause: String,
  impact: String,
  status: {
    type: String,
    enum: ['identified', 'verified', 'rectifying', 'rectified', 'closed', 'rejected'],
    default: 'identified'
  },
  verifiedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  verifiedAt: Date,
  verificationResult: String,
  requiredSkills: [{
    type: String,
    enum: ['fire_fighting', 'chemical', 'mechanical', 'electrical', 'first_aid', 'hazmat']
  }],
  rectificationPlan: String,
  rectificationDeadline: Date,
  actualCompletionDate: Date,
  assignedTeam: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkTeam'
  },
  rectificationCost: Number,
  effectivenessEvaluation: String,
  closedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  closedAt: Date,
  workOrderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkOrder'
  },
  recurrencePrevention: String,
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
  }],
  isOverdue: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true
});

hiddenDangerSchema.index({ dangerId: 1 });
hiddenDangerSchema.index({ type: 1, severity: 1 });
hiddenDangerSchema.index({ status: 1, createdAt: -1 });
hiddenDangerSchema.index({ location: '2dsphere' });

hiddenDangerSchema.pre('save', function(next) {
  if (this.rectificationDeadline) {
    this.isOverdue = new Date() > this.rectificationDeadline && 
      this.status !== 'rectified' && this.status !== 'closed';
  }
  next();
});

module.exports = mongoose.model('HiddenDanger', hiddenDangerSchema);
