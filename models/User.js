const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: [true, '用户名不能为空'],
    unique: true,
    trim: true,
    maxlength: 50
  },
  password: {
    type: String,
    required: [true, '密码不能为空'],
    minlength: 6,
    select: false
  },
  realName: {
    type: String,
    required: [true, '真实姓名不能为空'],
    trim: true
  },
  phone: {
    type: String,
    required: [true, '手机号不能为空'],
    unique: true,
    match: [/^1[3-9]\d{9}$/, '请输入有效的手机号']
  },
  email: {
    type: String,
    match: [/^\S+@\S+\.\S+$/, '请输入有效的邮箱地址']
  },
  role: {
    type: String,
    enum: ['admin', 'safety_manager', 'inspector', 'maintenance', 'dispatcher', 'guard'],
    default: 'inspector',
    required: true
  },
  skills: [{
    type: String,
    enum: ['fire_fighting', 'chemical', 'mechanical', 'electrical', 'first_aid', 'hazmat']
  }],
  department: {
    type: String,
    trim: true
  },
  zone: {
    type: String,
    trim: true
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'on_leave'],
    default: 'active'
  },
  location: {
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
  lastLocationUpdate: Date,
  isStationary: {
    type: Boolean,
    default: false
  },
  stationarySince: Date,
  avatar: String,
  badgeId: String
}, {
  timestamps: true
});

userSchema.index({ location: '2dsphere' });

userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

userSchema.methods.comparePassword = async function(candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
