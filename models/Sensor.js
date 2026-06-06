const mongoose = require('mongoose');

const sensorSchema = new mongoose.Schema({
  sensorId: {
    type: String,
    required: [true, '传感器ID不能为空'],
    unique: true
  },
  name: {
    type: String,
    required: [true, '传感器名称不能为空'],
    trim: true
  },
  type: {
    type: String,
    enum: ['temperature', 'pressure', 'level', 'gas', 'flow', 'vibration', 'humidity', 'ph'],
    required: true
  },
  hazardId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Hazard',
    required: true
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
    },
    description: String
  },
  unit: {
    type: String,
    required: true
  },
  samplingInterval: {
    type: Number,
    default: 30,
    description: '采样间隔（秒）'
  },
  range: {
    min: Number,
    max: Number
  },
  accuracy: Number,
  manufacturer: String,
  model: String,
  installDate: Date,
  lastCalibration: Date,
  nextCalibration: Date,
  status: {
    type: String,
    enum: ['online', 'offline', 'fault', 'maintenance'],
    default: 'online'
  },
  lastDataTime: Date,
  lastValue: Number,
  batteryLevel: {
    type: Number,
    min: 0,
    max: 100
  },
  signalStrength: {
    type: Number,
    min: 0,
    max: 100
  },
  firmwareVersion: String
}, {
  timestamps: true
});

sensorSchema.index({ sensorId: 1 });
sensorSchema.index({ hazardId: 1 });
sensorSchema.index({ status: 1 });
sensorSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('Sensor', sensorSchema);
