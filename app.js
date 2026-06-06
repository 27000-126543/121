require('dotenv').config();

const express = require('express');
const http = require('http');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
const xss = require('xss-clean');

const connectDB = require('./config/database');
const { isDBConnected } = require('./config/database');
const { connectRedis, isRedisConnected } = require('./config/redis');
const logger = require('./utils/logger');
const errorHandler = require('./middleware/errorHandler');
const AppError = require('./utils/appError');
const { initWebSocket, getWebSocket } = require('./sockets/websocket');
const schedulerService = require('./services/schedulerService');

const authRoutes = require('./routes/authRoutes');
const sensorRoutes = require('./routes/sensorRoutes');
const inspectionRoutes = require('./routes/inspectionRoutes');
const personnelRoutes = require('./routes/personnelRoutes');
const vehicleRoutes = require('./routes/vehicleRoutes');
const equipmentRoutes = require('./routes/equipmentRoutes');
const drillRoutes = require('./routes/drillRoutes');
const reportRoutes = require('./routes/reportRoutes');
const notificationRoutes = require('./routes/notificationRoutes');

process.on('uncaughtException', (err) => {
  logger.error('UNCAUGHT EXCEPTION! Shutting down...');
  logger.error(err.name, err.message);
  logger.error(err.stack);
  process.exit(1);
});

const app = express();
const server = http.createServer(app);

app.use(helmet());

const limiter = rateLimit({
  max: 1000,
  windowMs: 60 * 60 * 1000,
  message: 'Too many requests from this IP, please try again in an hour!'
});
app.use('/api', limiter);

app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(mongoSanitize());
app.use(xss());

app.use((req, res, next) => {
  req.requestTime = new Date().toISOString();
  next();
});

app.use((req, res, next) => {
  if (!isDBConnected() && !['/', '/health', '/api/v1/auth/login', '/api/v1/auth/register'].includes(req.path)) {
    return res.status(503).json({
      status: 'error',
      message: 'Database service unavailable',
      error: 'MongoDB connection not available. Please ensure MongoDB is running.',
      code: 'DB_UNAVAILABLE'
    });
  }
  next();
});

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'success',
    message: '智慧化工园区安全生产与应急调度系统 API 运行正常',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    services: {
      mongodb: isDBConnected() ? 'connected' : 'disconnected',
      redis: isRedisConnected() ? 'connected' : 'fallback'
    }
  });
});

app.get('/', (req, res) => {
  res.status(200).json({
    status: 'success',
    message: '智慧化工园区安全生产与应急调度系统 API',
    version: '1.0.0',
    docs: '/api/docs',
    health: '/health'
  });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/sensors', sensorRoutes);
app.use('/api/v1/inspection', inspectionRoutes);
app.use('/api/v1/personnel', personnelRoutes);
app.use('/api/v1/vehicles', vehicleRoutes);
app.use('/api/v1/equipment', equipmentRoutes);
app.use('/api/v1/drills', drillRoutes);
app.use('/api/v1/reports', reportRoutes);
app.use('/api/v1/notifications', notificationRoutes);

app.all('*', (req, res, next) => {
  next(new AppError(`Can't find ${req.originalUrl} on this server!`, 404));
});

app.use(errorHandler);

const PORT = process.env.PORT || 3000;

const initializeConnections = async () => {
  logger.info('Step 1: Connecting to MongoDB...');
  await connectDB();
  
  logger.info('Step 2: Connecting to Redis...');
  await connectRedis();
  
  return { dbConnected: isDBConnected(), redisConnected: isRedisConnected() };
};

const initializeServices = async () => {
  logger.info('Step 3: Initializing WebSocket...');
  initWebSocket(server);
  
  logger.info('Step 4: Initializing scheduled tasks...');
  try {
    await schedulerService.init();
    logger.info('Scheduled tasks initialized');
  } catch (schedulerError) {
    logger.warn('Scheduler initialization failed, continuing without scheduled tasks:', schedulerError.message);
  }
};

const startServer = async (options = {}) => {
  const { autoListen = true, skipScheduledTasks = false } = options;
  
  try {
    logger.info('Starting server initialization...');
    
    if (!options.skipConnections) {
      await initializeConnections();
    }
    
    if (!skipScheduledTasks) {
      await initializeServices();
    } else {
      logger.info('Step 3: Initializing WebSocket...');
      initWebSocket(server);
    }
    
    logger.info('Step 5: Starting HTTP server...');

    if (autoListen) {
      server.listen(PORT, () => {
        logger.info(`\n`);
        logger.info(`🚀 智慧化工园区安全生产与应急调度系统 API 服务启动成功!`);
        logger.info(`📡 服务端口: ${PORT}`);
        logger.info(`🌍 环境: ${process.env.NODE_ENV || 'development'}`);
        logger.info(`⏰ 定时任务: ${skipScheduledTasks ? '已跳过' : '已启动'}`);
        logger.info(`🔌 WebSocket: 已就绪`);
        logger.info(`📊 API文档: http://localhost:${PORT}/`);
        logger.info(`💚 健康检查: http://localhost:${PORT}/health`);
        logger.info(`\n`);
        logger.info(`📋 功能模块:`);
        logger.info(`   ✅ 1. 危险源传感器数据采集与安全预警`);
        logger.info(`   ✅ 2. 巡检与隐患整改管理`);
        logger.info(`   ✅ 3. 人员定位与轨迹监控`);
        logger.info(`   ✅ 4. 车辆入园管理`);
        logger.info(`   ✅ 5. 消防设备管理`);
        logger.info(`   ✅ 6. 应急演练管理`);
        logger.info(`   ✅ 7. 安全运营报告与Excel导出`);
        logger.info(`   ✅ 8. 实时消息推送`);
        logger.info(`\n`);
      });
    }
    
    return { app, server };
  } catch (error) {
    logger.error('Failed to start server:', error);
    logger.error('Error details:', error.stack);
    if (autoListen) {
      process.exit(1);
    }
    throw error;
  }
};

process.on('unhandledRejection', (err) => {
  logger.error('UNHANDLED REJECTION! Shutting down...');
  logger.error(err.name, err.message);
  logger.error(err.stack);
  if (server.listening) {
    server.close(() => {
      process.exit(1);
    });
  } else {
    process.exit(1);
  }
});

process.on('SIGTERM', () => {
  logger.info('👋 SIGTERM RECEIVED. Shutting down gracefully');
  try {
    schedulerService.stop();
  } catch (e) {
    logger.warn('Error stopping scheduler:', e.message);
  }
  if (server.listening) {
    server.close(() => {
      logger.info('💥 Process terminated!');
    });
  }
});

if (require.main === module) {
  startServer();
}

module.exports = app;
module.exports.startServer = startServer;
module.exports.initializeConnections = initializeConnections;
module.exports.server = server;
