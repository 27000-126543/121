const mongoose = require('mongoose');

const fireEquipmentSchema = new mongoose.Schema({
  equipmentId: {
    type: String,
    unique: true,
    required: true
  },
  name: {
    type: String,
    required: true
  },
  type: {
    type: String,
    enum: ['fire_extinguisher', 'hydrant', 'hose_reel', 'fire_alarm', 'sprinkler_system', 'fire_pump', 'emergency_light', 'first_aid_kit', 'other'],
    required: true
  },
  model: String,
  manufacturer: String,
  serialNumber: String,
  location: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number],
      required: true
    },
    address: String,
    zone: String,
    building: String,
    floor: String,
    room: String
  },
  capacity: {
    value: Number,
    unit: String
  },
  fireClass: [String],
  pressure: {
    current: Number,
    min: Number,
    max: Number,
    unit: { type: String, default: 'MPa' }
  },
  weight: Number,
  installationDate: Date,
  manufactureDate: Date,
  expiryDate: {
    type: Date,
    required: true
  },
  lastInspection: {
    date: Date,
    inspector: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    result: {
      type: String,
      enum: ['pass', 'fail', 'needs_attention']
    },
    comments: String,
    pressure: Number
  },
  nextInspectionDate: {
    type: Date,
    required: true
  },
  lastMaintenance: {
    date: Date,
    technician: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    type: String,
    partsReplaced: [String],
    cost: Number
  },
  status: {
    type: String,
    enum: ['normal', 'low_pressure', 'expiring_soon', 'expired', 'maintenance', 'faulty', 'replaced', 'removed'],
    default: 'normal'
  },
  healthStatus: {
    type: Number,
    min: 0,
    max: 100,
    default: 100
  },
  maintenanceHistory: [{
    date: Date,
    type: String,
    technician: String,
    description: String,
    cost: Number
  }],
  inspectionHistory: [{
    date: Date,
    inspector: String,
    result: String,
    pressure: Number,
    comments: String
  }],
  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  maintenanceTasks: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkOrder'
  }],
  qrCode: String,
  nfcTag: String,
  notes: String,
  alerts: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Alert'
  }]
}, {
  timestamps: true
});

fireEquipmentSchema.index({ equipmentId: 1 });
fireEquipmentSchema.index({ type: 1, status: 1 });
fireEquipmentSchema.index({ expiryDate: 1 });
fireEquipmentSchema.index({ nextInspectionDate: 1 });
fireEquipmentSchema.index({ location: '2dsphere' });

fireEquipmentSchema.pre('save', function(next) {
  const now = new Date();
  const thirtyDays = 30 * 24 * 60 * 60 * 1000;
  
  if (this.expiryDate < now) {
    this.status = 'expired';
  } else if (this.expiryDate < new Date(now.getTime() + thirtyDays)) {
    if (this.status !== 'faulty' && this.status !== 'maintenance') {
      this.status = 'expiring_soon';
    }
  }
  
  if (this.pressure && this.pressure.current < this.pressure.min) {
    if (this.status !== 'expired') {
      this.status = 'low_pressure';
    }
  }
  
  next();
});

module.exports = mongoose.model('FireEquipment', fireEquipmentSchema);
