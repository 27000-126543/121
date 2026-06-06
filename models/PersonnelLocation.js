const mongoose = require('mongoose');

const personnelLocationSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  location: {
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
  zone: String,
  accuracy: Number,
  timestamp: {
    type: Date,
    default: Date.now,
    index: true
  },
  source: {
    type: String,
    enum: ['gps', 'beacon', 'rfid', 'wifi', 'manual'],
    default: 'gps'
  },
  isInHighRiskZone: {
    type: Boolean,
    default: false
  },
  highRiskZoneId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone'
  },
  isAuthorized: {
    type: Boolean,
    default: true
  },
  speed: Number,
  bearing: Number,
  altitude: Number,
  batteryLevel: Number,
  deviceStatus: {
    type: String,
    enum: ['active', 'inactive', 'low_battery', 'offline'],
    default: 'active'
  },
  isStationary: {
    type: Boolean,
    default: false
  },
  stationarySince: Date,
  alertStatus: {
    type: String,
    enum: ['normal', 'unauthorized_zone', 'stationary_timeout', 'sos', 'fall_detected'],
    default: 'normal'
  },
  sos: {
    active: {
      type: Boolean,
      default: false
    },
    triggeredAt: Date,
    reason: String
  }
}, {
  timestamps: false
});

personnelLocationSchema.index({ userId: 1, timestamp: -1 });
personnelLocationSchema.index({ location: '2dsphere' });
personnelLocationSchema.index({ alertStatus: 1, timestamp: -1 });
personnelLocationSchema.index({ 'sos.active': 1 });

module.exports = mongoose.model('PersonnelLocation', personnelLocationSchema);
