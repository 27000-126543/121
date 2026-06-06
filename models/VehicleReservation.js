const mongoose = require('mongoose');

const vehicleReservationSchema = new mongoose.Schema({
  reservationId: {
    type: String,
    unique: true,
    required: true
  },
  vehicleId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vehicle',
    required: true
  },
  plateNumber: {
    type: String,
    required: true
  },
  applicant: {
    name: String,
    phone: String,
    company: String
  },
  driverName: {
    type: String,
    required: true
  },
  driverPhone: {
    type: String,
    required: true
  },
  vehicleType: String,
  transportMaterial: String,
  materialDangerLevel: {
    type: String,
    enum: ['low', 'medium', 'high', 'extreme']
  },
  unNumber: String,
  purpose: {
    type: String,
    required: true
  },
  entryZone: {
    type: String,
    required: true
  },
  plannedEntryTime: {
    type: Date,
    required: true
  },
  plannedExitTime: {
    type: Date,
    required: true
  },
  cargoQuantity: {
    value: Number,
    unit: String
  },
  emergencyContact: {
    name: String,
    phone: String
  },
  safetyMeasures: [String],
  documents: [{
    type: String,
    url: String,
    name: String
  }],
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'cancelled', 'completed', 'expired'],
    default: 'pending'
  },
  approvalComments: String,
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  approvedAt: Date,
  rejectedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  rejectedAt: Date,
  rejectionReason: String,
  actualEntryTime: Date,
  actualExitTime: Date,
  checkInBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  checkOutBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  complianceCheck: {
    passed: Boolean,
    issues: [String],
    checkedAt: Date,
    checkedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }
  },
  violations: [{
    type: {
      type: String,
      enum: ['speeding', 'unauthorized_zone', 'parking', 'other']
    },
    description: String,
    time: Date,
    location: {
      type: [Number]
    },
    speed: Number
  }]
}, {
  timestamps: true
});

vehicleReservationSchema.index({ reservationId: 1 });
vehicleReservationSchema.index({ vehicleId: 1, createdAt: -1 });
vehicleReservationSchema.index({ status: 1, plannedEntryTime: 1 });
vehicleReservationSchema.index({ plateNumber: 1, plannedEntryTime: 1 });

module.exports = mongoose.model('VehicleReservation', vehicleReservationSchema);
