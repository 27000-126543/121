const mongoose = require('mongoose');

const workOrderSchema = new mongoose.Schema({
  orderId: {
    type: String,
    unique: true,
    required: true
  },
  type: {
    type: String,
    enum: ['emergency_inspection', 'rectification', 'maintenance', 'equipment_replace', 'drill'],
    required: true
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    required: true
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
  alertId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Alert'
  },
  hiddenDangerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'HiddenDanger'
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
  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  assignedTeam: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkTeam'
  },
  assignedAt: Date,
  dueDate: Date,
  requiredSkills: [{
    type: String,
    enum: ['fire_fighting', 'chemical', 'mechanical', 'electrical', 'first_aid', 'hazmat']
  }],
  status: {
    type: String,
    enum: ['assigned', 'accepted', 'in_progress', 'completed', 'reviewed', 'cancelled', 'escalated'],
    default: 'assigned'
  },
  acceptedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  acceptedAt: Date,
  completedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  completedAt: Date,
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  reviewedAt: Date,
  escalatedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  escalatedAt: Date,
  escalationReason: String,
  inspectionData: {
    temperature: Number,
    pressure: Number,
    gasConcentration: Number,
    otherReadings: mongoose.Schema.Types.Mixed,
    description: String,
    isRealHazard: Boolean,
    verificationResult: String
  },
  photos: [{
    url: String,
    caption: String,
    uploadedAt: Date
  }],
  resolution: String,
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
  handlingTime: Number,
  isOverdue: {
    type: Boolean,
    default: false
  },
  overdueCount: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

workOrderSchema.index({ orderId: 1 });
workOrderSchema.index({ assignedTo: 1, status: 1 });
workOrderSchema.index({ status: 1, createdAt: -1 });
workOrderSchema.index({ type: 1, priority: 1 });
workOrderSchema.index({ dueDate: 1 });
workOrderSchema.index({ location: '2dsphere' });

workOrderSchema.pre('save', function(next) {
  if (this.dueDate && this.assignedAt) {
    this.isOverdue = new Date() > this.dueDate && this.status !== 'completed' && this.status !== 'reviewed';
  }
  if (this.completedAt && this.acceptedAt) {
    this.handlingTime = (this.completedAt - this.acceptedAt) / 1000;
  }
  next();
});

module.exports = mongoose.model('WorkOrder', workOrderSchema);
