const redis = require('redis');
const logger = require('../utils/logger');

let client = null;
let isRedisAvailable = false;

class MemoryRedisFallback {
  constructor() {
    this.store = new Map();
    logger.warn('⚠️  Using in-memory fallback for Redis. Caching and queue features may be limited.');
    logger.warn('⚠️  Data will be lost when the server restarts.');
  }
  
  async get(key) {
    return this.store.get(key) || null;
  }
  
  async set(key, value) {
    this.store.set(key, value);
    return 'OK';
  }
  
  async setEx(key, seconds, value) {
    this.store.set(key, value);
    setTimeout(() => this.store.delete(key), seconds * 1000);
    return 'OK';
  }
  
  async del(key) {
    return this.store.delete(key) ? 1 : 0;
  }
  
  async exists(key) {
    return this.store.has(key) ? 1 : 0;
  }
  
  async incr(key) {
    const current = parseInt(this.store.get(key) || '0', 10);
    this.store.set(key, (current + 1).toString());
    return current + 1;
  }
  
  async decr(key) {
    const current = parseInt(this.store.get(key) || '0', 10);
    this.store.set(key, (current - 1).toString());
    return current - 1;
  }
  
  async expire(key, seconds) {
    const value = this.store.get(key);
    if (value !== undefined) {
      setTimeout(() => this.store.delete(key), seconds * 1000);
      return 1;
    }
    return 0;
  }
  
  async keys(pattern) {
    const regex = new RegExp(`^${pattern.replace(/\*/g, '.*')}$`);
    return Array.from(this.store.keys()).filter(k => regex.test(k));
  }
  
  async hget(key, field) {
    const hash = this.store.get(key);
    if (!hash || typeof hash !== 'object') return null;
    return hash[field] || null;
  }
  
  async hset(key, field, value) {
    let hash = this.store.get(key);
    if (!hash || typeof hash !== 'object') hash = {};
    hash[field] = value;
    this.store.set(key, hash);
    return 1;
  }
  
  async hgetall(key) {
    return this.store.get(key) || {};
  }
  
  async lpush(key, value) {
    let list = this.store.get(key);
    if (!Array.isArray(list)) list = [];
    list.unshift(value);
    this.store.set(key, list);
    return list.length;
  }
  
  async rpush(key, value) {
    let list = this.store.get(key);
    if (!Array.isArray(list)) list = [];
    list.push(value);
    this.store.set(key, list);
    return list.length;
  }
  
  async lpop(key) {
    let list = this.store.get(key);
    if (!Array.isArray(list) || list.length === 0) return null;
    const value = list.shift();
    this.store.set(key, list);
    return value;
  }
  
  async rpop(key) {
    let list = this.store.get(key);
    if (!Array.isArray(list) || list.length === 0) return null;
    const value = list.pop();
    this.store.set(key, list);
    return value;
  }
  
  async sadd(key, value) {
    let set = this.store.get(key);
    if (!(set instanceof Set)) set = new Set();
    const had = set.has(value);
    set.add(value);
    this.store.set(key, set);
    return had ? 0 : 1;
  }
  
  async smembers(key) {
    const set = this.store.get(key);
    return set instanceof Set ? Array.from(set) : [];
  }
  
  async srem(key, value) {
    const set = this.store.get(key);
    if (!(set instanceof Set)) return 0;
    const had = set.has(value);
    set.delete(value);
    this.store.set(key, set);
    return had ? 1 : 0;
  }
  
  quit() {
    this.store.clear();
  }
  
  on(event, handler) {
    
  }
}

const connectRedis = async () => {
  try {
    const redisUri = process.env.REDIS_URI;
    
    if (!redisUri || process.env.DISABLE_REDIS === 'true') {
      logger.info('Redis disabled by configuration, using in-memory fallback');
      client = new MemoryRedisFallback();
      isRedisAvailable = false;
      return client;
    }
    
    logger.info(`Attempting to connect to Redis: ${redisUri.replace(/\/\/.*:.*@/, '//***:***@')}`);
    
    client = redis.createClient({
      url: redisUri,
      socket: {
        reconnectStrategy: (attempts) => {
          if (attempts > 3) {
            logger.warn('Redis reconnection attempts exhausted, switching to in-memory fallback');
            client = new MemoryRedisFallback();
            isRedisAvailable = false;
            return new Error('Redis unavailable');
          }
          return Math.min(attempts * 100, 3000);
        },
        connectTimeout: 5000,
      },
    });
    
    client.on('error', err => {
      logger.warn(`Redis Client Error: ${err.message}`);
    });
    client.on('connect', () => {
      logger.info('✅ Redis connected successfully');
      isRedisAvailable = true;
    });
    client.on('ready', () => {
      logger.info('✅ Redis client ready');
      isRedisAvailable = true;
    });
    client.on('end', () => {
      logger.warn('Redis connection closed');
      isRedisAvailable = false;
    });
    client.on('reconnecting', () => {
      logger.info('Attempting to reconnect to Redis...');
    });
    
    try {
      await client.connect();
      isRedisAvailable = true;
      
      await client.ping();
      logger.info('✅ Redis ping successful, connection verified');
      
      return client;
    } catch (connectError) {
      logger.warn(`Redis connection failed: ${connectError.message}`);
      logger.info('Falling back to in-memory cache for Redis...');
      
      try {
        client.quit();
      } catch (e) {
        
      }
      
      client = new MemoryRedisFallback();
      isRedisAvailable = false;
      return client;
    }
  } catch (error) {
    logger.warn(`Redis initialization failed: ${error.message}`);
    logger.info('Using in-memory fallback for Redis...');
    client = new MemoryRedisFallback();
    isRedisAvailable = false;
    return client;
  }
};

const getRedisClient = () => {
  if (!client) {
    throw new Error('Redis client not initialized');
  }
  return client;
};

const isRedisConnected = () => {
  return isRedisAvailable;
};

module.exports = { connectRedis, getRedisClient, isRedisConnected };
