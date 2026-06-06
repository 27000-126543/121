const mongoose = require('mongoose');

const sensorDataSchema = new mongoose.Schema({
  sensorId: {
    type: String,
    required: true,
    index: true
  },
  hazardId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Hazard',
    index: true
  },
  sensorType: {
    type: String,
    enum: ['temperature', 'pressure', 'level', 'gas', 'flow', 'vibration', 'humidity', 'ph'],
    required: true
  },
  value: {
    type: Number,
    required: true
  },
  unit: String,
  timestamp: {
    type: Date,
    default: Date.now,
    index: true
  },
  quality: {
    type: String,
    enum: ['good', 'uncertain', 'bad'],
    default: 'good'
  },
  anomalyScore: Number,
  safetyLevel: {
    type: String,
    enum: ['safe', 'yellow', 'orange', 'red'],
    default: 'safe'
  },
  trend: {
    type: String,
    enum: ['rising', 'falling', 'stable'],
    default: 'stable'
  },
  prediction: {
    predictedValue: Number,
    predictedTime: Date,
    confidence: Number
  }
}, {
  timestamps: false
});

sensorDataSchema.index({ sensorId: 1, timestamp: -1 });
sensorDataSchema.index({ hazardId: 1, timestamp: -1 });
sensorDataSchema.index({ safetyLevel: 1, timestamp: -1 });
sensorDataSchema.index({ timestamp: -1 });

sensorDataSchema.set('toJSON', {
  transform: function(doc, ret) {
    delete ret.__v;
    return ret;
  }
});

module.exports = mongoose.model('SensorData', sensorDataSchema);
