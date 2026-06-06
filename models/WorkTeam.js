const mongoose = require('mongoose');

const workTeamSchema = new mongoose.Schema({
  teamId: {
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
    enum: ['fire_fighting', 'chemical', 'mechanical', 'electrical', 'first_aid', 'rescue', 'maintenance', 'inspection', 'comprehensive'],
    required: true
  },
  description: String,
  leader: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  members: [{
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    role: String,
    joinedAt: Date
  }],
  skills: [{
    type: String,
    enum: ['fire_fighting', 'chemical', 'mechanical', 'electrical', 'first_aid', 'hazmat', 'rescue', 'welding', 'lifting']
  }],
  zone: String,
  workArea: String,
  availability: {
    type: String,
    enum: ['available', 'on_duty', 'off_duty', 'on_mission', 'training'],
    default: 'available'
  },
  currentMission: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WorkOrder'
  },
  responseTime: {
    average: Number,
    best: Number,
    worst: Number
  },
  performanceScore: {
    type: Number,
    min: 0,
    max: 100,
    default: 80
  },
  completedMissions: {
    type: Number,
    default: 0
  },
  equipment: [{
    name: String,
    type: String,
    quantity: Number,
    status: String
  }],
  contactInfo: {
    phone: String,
    radioChannel: String,
    emergencyContact: String
  },
  schedule: [{
    day: String,
    startTime: String,
    endTime: String
  }],
  status: {
    type: String,
    enum: ['active', 'inactive', 'training', 'disbanded'],
    default: 'active'
  },
  matchingCriteria: {
    hazardTypes: [String],
    dangerLevels: [String],
    minSkills: [String]
  }
}, {
  timestamps: true
});

workTeamSchema.index({ teamId: 1 });
workTeamSchema.index({ type: 1, availability: 1 });
workTeamSchema.index({ zone: 1, status: 1 });
workTeamSchema.index({ skills: 1, availability: 1 });
workTeamSchema.index({ 'members.userId': 1 });

workTeamSchema.methods.hasSkill = function(skill) {
  return this.skills.includes(skill);
};

workTeamSchema.methods.hasAllSkills = function(requiredSkills) {
  return requiredSkills.every(skill => this.skills.includes(skill));
};

module.exports = mongoose.model('WorkTeam', workTeamSchema);
