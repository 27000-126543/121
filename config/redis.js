const redis = require('redis');
const logger = require('../utils/logger');

let client = null;

const initRedis = async () => {
  try {
    client = redis.createClient({
      url: process.env.REDIS_URI
    });
    
    client.on('error', err => logger.error('Redis Client Error', err));
    client.on('connect', () => logger.info('Redis connected successfully'));
    client.on('ready', () => logger.info('Redis client ready'));
    
    await client.connect();
    return client;
  } catch (error) {
    logger.error(`Redis initialization failed: ${error.message}`);
    throw error;
  }
};

const getRedisClient = () => {
  if (!client) {
    throw new Error('Redis client not initialized');
  }
  return client;
};

module.exports = { initRedis, getRedisClient };
