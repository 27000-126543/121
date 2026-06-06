const mongoose = require('mongoose');
const logger = require('../utils/logger');

let isConnected = false;

const connectDB = async () => {
  try {
    const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/smart-park-safety';
    
    logger.info(`Attempting to connect to MongoDB: ${mongoUri.replace(/\/\/.*:.*@/, '//***:***@')}`);
    
    const conn = await mongoose.connect(mongoUri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      connectTimeoutMS: 10000,
      heartbeatFrequencyMS: 10000,
    });
    
    try {
      const adminDb = conn.connection.db.admin();
      const mongoVersion = await adminDb.serverStatus();
      logger.info(`✅ MongoDB Connected: ${conn.connection.host}, Version: ${mongoVersion.version}`);
    } catch (e) {
      logger.info(`✅ MongoDB Connected: ${conn.connection.host}`);
    }
    
    isConnected = true;
    
    mongoose.connection.on('error', err => {
      logger.error(`MongoDB connection error: ${err}`);
      isConnected = false;
    });
    
    mongoose.connection.on('disconnected', () => {
      logger.warn('MongoDB disconnected');
      isConnected = false;
    });
    
    mongoose.connection.on('reconnected', () => {
      logger.info('MongoDB reconnected');
      isConnected = true;
    });
    
    return conn;
  } catch (error) {
    logger.error(`⚠️  Database connection failed: ${error.message}`);
    logger.warn('⚠️  MongoDB is not available. Server will start with limited functionality.');
    logger.warn('⚠️  Database-dependent features will not work until MongoDB is available.');
    logger.info('💡 To install MongoDB: brew tap mongodb/brew && brew install mongodb-community@7.0');
    logger.info('💡 To start MongoDB: brew services start mongodb-community@7.0');
    
    isConnected = false;
    return null;
  }
};

const isDBConnected = () => {
  return isConnected;
};

module.exports = connectDB;
module.exports.isDBConnected = isDBConnected;
