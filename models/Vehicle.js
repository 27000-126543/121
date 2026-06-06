const mongoose = require('mongoose');

const vehicleSchema = new mongoose.Schema({
  plateNumber: {
    type: String,
    required: [true, '车牌号不能为空'],
    unique: true,
    trim: true
  },
  vehicleType: {
    type: String,
    enum: ['tanker', 'truck', 'van', 'bus', 'car', 'forklift', 'crane', 'other'],
    required: true
  },
  transportMaterial: {
    type: String,
    trim: true
  },
  materialDangerLevel: {
    type: String,
    enum: ['low', 'medium', 'high', 'extreme']
  },
  unNumber: String,
  owner: {
    type: String,
    trim: true
  },
  driverName: String,
  driverPhone: String,
  driverLicense: String,
  vehicleLicense: String,
  insuranceExpiry: Date,
  inspectionExpiry: Date,
  hazardousTransportPermit: String,
  permitExpiry: Date,
  color: String,
  brand: String,
  model: String,
  capacity: {
    value: Number,
    unit: String
  },
  currentLocation: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number],
      default: [0, 0]
    }
  },
  isInPark: {
    type: Boolean,
    default: false
  },
  entryTime: Date,
  exitTime: Date,
  approvedZone: String,
  speed: Number,
  maxSpeedLimit: {
    type: Number,
    default: 20
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'maintenance', 'banned'],
    default: 'active'
  },
  violationCount: {
    type: Number,
    default: 0
  },
  lastViolationAt: Date,
  restricted: {
    type: Boolean,
    default: false
  },
  restrictionReason: String,
  restrictionEnd: Date,
  entryRecords: [{
    entryTime: Date,
    exitTime: Date,
    purpose: String,
    approvedBy: String,
    zone: String
  }],
  emergencyContacts: [{
    name: String,
    phone: String,
    relationship: String
  }]
}, {
  timestamps: true
});

vehicleSchema.index({ plateNumber: 1 });
vehicleSchema.index({ vehicleType: 1 });
vehicleSchema.index({ isInPark: 1 });
vehicleSchema.index({ currentLocation: '2dsphere' });
vehicleSchema.index({ 'transportMaterial': 'text' });

module.exports = mongoose.model('Vehicle', vehicleSchema);
