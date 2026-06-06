const mongoose = require('mongoose');

const hazardSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, '危险源名称不能为空'],
    trim: true
  },
  code: {
    type: String,
    required: [true, '危险源编号不能为空'],
    unique: true
  },
  type: {
    type: String,
    enum: ['tank', 'reactor', 'pipeline', 'storage', 'gas_cylinder', 'pressure_vessel', 'other'],
    required: true
  },
  hazardLevel: {
    type: String,
    enum: ['major', 'greater', 'general', 'minor'],
    required: true
  },
  material: {
    type: String,
    required: [true, '物料名称不能为空']
  },
  materialProperties: {
    flammable: Boolean,
    explosive: Boolean,
    toxic: Boolean,
    corrosive: Boolean,
    oxidizing: Boolean,
    flashPoint: Number,
    boilingPoint: Number,
    autoIgnitionTemp: Number,
    explosionLimit: {
      lower: Number,
      upper: Number
    }
  },
  capacity: {
    value: Number,
    unit: String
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
    address: String,
    zone: String
  },
  thresholds: {
    temperature: {
      yellow: Number,
      orange: Number,
      red: Number,
      unit: { type: String, default: '°C' }
    },
    pressure: {
      yellow: Number,
      orange: Number,
      red: Number,
      unit: { type: String, default: 'MPa' }
    },
    level: {
      yellow: Number,
      orange: Number,
      red: Number,
      unit: { type: String, default: '%' }
    },
    gasConcentration: {
      yellow: Number,
      orange: Number,
      red: Number,
      unit: { type: String, default: '%LEL' }
    },
    flowRate: {
      yellow: Number,
      orange: Number,
      red: Number,
      unit: { type: String, default: 'm³/h' }
    }
  },
  safetyLevel: {
    type: String,
    enum: ['safe', 'warning', 'danger', 'critical'],
    default: 'safe'
  },
  lastSafetyCalculation: Date,
  status: {
    type: String,
    enum: ['normal', 'maintenance', 'offline', 'fault'],
    default: 'normal'
  },
  controlDevices: [{
    type: {
      type: String,
      enum: ['sprinkler', 'valve', 'exhaust_fan', 'emergency_shutdown', 'fire_extinguisher']
    },
    deviceId: String,
    name: String,
    status: {
      type: String,
      enum: ['normal', 'activated', 'fault']
    },
    autoControl: {
      type: Boolean,
      default: true
    }
  }],
  responsiblePerson: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  description: String,
  emergencyPlan: String
}, {
  timestamps: true
});

hazardSchema.index({ location: '2dsphere' });
hazardSchema.index({ code: 1 });
hazardSchema.index({ hazardLevel: 1 });
hazardSchema.index({ safetyLevel: 1 });

module.exports = mongoose.model('Hazard', hazardSchema);
