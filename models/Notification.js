const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  notificationId: {
    type: String,
    unique: true,
    required: true
  },
  type: {
    type: String,
    enum: ['alert', 'work_order', 'hidden_danger', 'personnel', 'vehicle', 'equipment', 'drill', 'system', 'report'],
    required: true
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'medium'
  },
  title: {
    type: String,
    required: true
  },
  content: {
    type: String,
    required: true
  },
  relatedId: mongoose.Schema.Types.ObjectId,
  relatedType: String,
  alertLevel: {
    type: String,
    enum: ['yellow', 'orange', 'red']
  },
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  recipients: [{
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    read: {
      type: Boolean,
      default: false
    },
    readAt: Date,
    pushSent: {
      type: Boolean,
      default: false
    },
    pushResult: String,
    smsSent: {
      type: Boolean,
      default: false
    },
    smsResult: String
  }],
  channels: [{
    type: String,
    enum: ['websocket', 'push', 'sms', 'email', 'voice']
  }],
  status: {
    type: String,
    enum: ['pending', 'sent', 'delivered', 'failed'],
    default: 'pending'
  },
  sentAt: Date,
  expiresAt: Date,
  actionRequired: {
    type: Boolean,
    default: false
  },
  actionUrl: String,
  data: mongoose.Schema.Types.Mixed,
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
  }
}, {
  timestamps: true
});

notificationSchema.index({ notificationId: 1 });
notificationSchema.index({ 'recipients.userId': 1, 'recipients.read': 1, createdAt: -1 });
notificationSchema.index({ type: 1, priority: 1, createdAt: -1 });
notificationSchema.index({ status: 1, createdAt: -1 });
notificationSchema.index({ location: '2dsphere' });

notificationSchema.methods.markAsRead = function(userId) {
  const recipient = this.recipients.find(r => r.userId.toString() === userId.toString());
  if (recipient) {
    recipient.read = true;
    recipient.readAt = new Date();
    return this.save();
  }
  return Promise.resolve(null);
};

module.exports = mongoose.model('Notification', notificationSchema);
