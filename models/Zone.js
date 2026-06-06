const mongoose = require('mongoose');

const zoneSchema = new mongoose.Schema({
  zoneId: {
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
    enum: ['production', 'storage', 'office', 'high_risk', 'restricted', 'evacuation', 'assembly', 'entrance'],
    required: true
  },
  riskLevel: {
    type: String,
    enum: ['low', 'medium', 'high', 'extreme'],
    default: 'medium'
  },
  description: String,
  area: Number,
  boundary: {
    type: {
      type: String,
      enum: ['Polygon'],
      default: 'Polygon'
    },
    coordinates: {
      type: [[[Number]]],
      required: true
    }
  },
  center: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number],
      required: true
    }
  },
  hazards: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Hazard'
  }],
  equipment: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'FireEquipment'
  }],
  authorizedRoles: [{
    type: String,
    enum: ['admin', 'safety_manager', 'inspector', 'maintenance', 'dispatcher', 'guard']
  }],
  authorizedPersonnel: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  maxOccupancy: Number,
  currentOccupancy: {
    type: Number,
    default: 0
  },
  safetyFeatures: [String],
  emergencyContacts: [{
    name: String,
    role: String,
    phone: String
  }],
  evacuationRoute: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  assemblyPoint: {
    type: {
      type: String,
      enum: ['Point']
    },
    coordinates: [Number]
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'maintenance', 'evacuated', 'locked_down'],
    default: 'active'
  },
  lastUpdated: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

zoneSchema.index({ zoneId: 1 });
zoneSchema.index({ type: 1, riskLevel: 1 });
zoneSchema.index({ boundary: '2dsphere' });
zoneSchema.index({ center: '2dsphere' });
zoneSchema.index({ status: 1 });

module.exports = mongoose.model('Zone', zoneSchema);
