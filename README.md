# 智慧化工园区安全生产与应急调度系统 后端API

## 项目概述

智慧化工园区安全生产与应急调度系统是一个综合性的工业安全管理平台，实现对化工园区内危险源、人员、车辆、设备的全方位监控和智能化应急调度。

## 技术栈

- **运行时**: Node.js
- **Web框架**: Express.js
- **数据库**: MongoDB (Mongoose ODM)
- **缓存/消息队列**: Redis
- **实时通信**: Socket.io
- **定时任务**: node-cron
- **任务队列**: Bull
- **Excel导出**: ExcelJS
- **日志系统**: Winston
- **认证**: JWT
- **位置处理**: MongoDB 2dsphere + geolib

## 核心功能模块

### 1. 危险源传感器数据采集与安全预警

- 各类危险源传感器实时上传温度、压力、液位等数据
- 系统根据物料特性和历史曲线自动计算安全等级
- 超过阈值立即触发多级预警（黄橙红）
- 生成联动控制信号（启动喷淋、关闭阀门）
- 自动分配应急工单给最近巡检员

### 2. 巡检与隐患整改管理

- 巡检员到场后上传现场检测数据和照片
- 系统自动比对判定是否为真实隐患
- 是则升级为整改任务
- 根据隐患类型、严重程度和人员技能智能匹配班组
- 超时未处理自动转上级

### 3. 人员定位与轨迹监控

- 人员定位与轨迹实时监控
- 当人员进入未授权高风险区自动告警
- 静止超10分钟自动告警并通知安全主管
- 触发附近人员疏散指令
- 支持SOS一键呼救

### 4. 车辆入园管理

- 入园车辆预约审批
- 根据车辆类型、运输物料危险等级校验合规性
- 违规或超速自动记录
- 限制入园次数

### 5. 消防设备管理

- 消防设备（灭火器、消火栓）有效期和压力巡检提醒
- 即将过期时自动生成更换任务
- 分配维保人员
- 完成后更新台账

### 6. 应急演练管理

- 根据历史事件和季节风险自动推荐演练科目和方案
- 自动分配参演人员
- 生成评估报告

### 7. 安全运营报告

- 每日凌晨自动生成安全运营报告
- 按区域统计告警响应时长、隐患整改率、巡检完成率、设备完好率
- 支持按日期和区域导出Excel

### 8. 实时消息推送

- 所有预警、工单状态、人员告警、演练通知实时推送到安全管理中心
- 推送到相关人员终端（WebSocket）

## 项目结构

```
/Users/mac/Desktop/代码/121/
├── app.js                    # 服务器入口文件
├── package.json              # 项目配置
├── .env                      # 环境变量
├── .env.example              # 环境变量模板
├── config/
│   ├── database.js           # MongoDB连接配置
│   └── redis.js              # Redis连接配置
├── middleware/
│   ├── auth.js               # JWT认证和权限控制
│   └── errorHandler.js       # 全局错误处理
├── models/                   # 17个数据模型
│   ├── index.js              # 模型导出入口
│   ├── User.js               # 用户模型
│   ├── Hazard.js             # 危险源模型
│   ├── Sensor.js             # 传感器模型
│   ├── SensorData.js         # 传感器数据模型
│   ├── Alert.js              # 告警模型
│   ├── WorkOrder.js          # 工单模型
│   ├── HiddenDanger.js       # 隐患模型
│   ├── PersonnelLocation.js  # 人员定位模型
│   ├── Vehicle.js            # 车辆模型
│   ├── VehicleReservation.js # 车辆预约模型
│   ├── FireEquipment.js      # 消防设备模型
│   ├── Drill.js              # 演练模型
│   ├── DailyReport.js        # 日报模型
│   ├── Notification.js       # 通知模型
│   ├── Zone.js               # 区域模型
│   ├── WorkTeam.js           # 班组模型
│   └── ControlSignal.js      # 控制信号模型
├── services/                 # 业务逻辑层
│   ├── safetyAlertService.js       # 安全预警服务
│   ├── inspectionService.js        # 巡检服务
│   ├── personnelLocationService.js # 人员定位服务
│   ├── vehicleService.js           # 车辆服务
│   ├── fireEquipmentService.js     # 消防设备服务
│   ├── drillService.js             # 演练服务
│   ├── dailyReportService.js       # 日报服务
│   ├── schedulerService.js         # 定时任务服务
│   └── notificationService.js      # 通知服务
├── routes/                   # API路由层
│   ├── authRoutes.js         # 认证路由
│   ├── sensorRoutes.js       # 传感器和告警路由
│   ├── inspectionRoutes.js   # 巡检路由
│   ├── personnelRoutes.js    # 人员路由
│   ├── vehicleRoutes.js      # 车辆路由
│   ├── equipmentRoutes.js    # 设备路由
│   ├── drillRoutes.js        # 演练路由
│   ├── reportRoutes.js       # 报告路由
│   └── notificationRoutes.js # 通知路由
├── sockets/
│   └── websocket.js          # WebSocket服务
└── utils/                    # 工具函数
    ├── logger.js             # 日志配置
    ├── appError.js           # 自定义错误类
    └── helpers.js            # 通用工具函数
```

## 快速开始

### 环境要求

- Node.js >= 14.0.0
- MongoDB >= 4.0
- Redis >= 6.0

### 安装依赖

```bash
npm install
```

### 环境变量配置

复制 `.env.example` 为 `.env` 并修改配置：

```bash
cp .env.example .env
```

配置项说明：

| 变量 | 说明 | 默认值 |
|------|------|--------|
| PORT | 服务端口 | 3000 |
| NODE_ENV | 运行环境 | development |
| MONGODB_URI | MongoDB连接地址 | mongodb://localhost:27017/smart-park-safety |
| REDIS_URI | Redis连接地址 | redis://localhost:6379 |
| JWT_SECRET | JWT加密密钥 | - |
| JWT_EXPIRES_IN | JWT过期时间 | 24h |
| UPLOAD_DIR | 上传文件目录 | ./uploads |
| ALERT_STATIONARY_TIMEOUT | 静止超时告警阈值(ms) | 600000 |
| DAILY_REPORT_HOUR | 每日报告生成小时 | 0 |
| DAILY_REPORT_MINUTE | 每日报告生成分钟 | 0 |

### 启动服务

**开发模式**：
```bash
npm run dev
```

**生产模式**：
```bash
npm start
```

### 健康检查

访问 `http://localhost:3000/health` 确认服务正常运行。

## API文档

### 认证接口 (`/api/v1/auth`)

| 方法 | 路径 | 说明 | 权限 |
|------|------|------|------|
| POST | `/register` | 用户注册 | 公开 |
| POST | `/login` | 用户登录 | 公开 |
| POST | `/logout` | 用户登出 | 已认证 |
| GET | `/me` | 获取当前用户信息 | 已认证 |
| PUT | `/password` | 修改密码 | 已认证 |

### 传感器与告警接口 (`/api/v1/sensors`)

| 方法 | 路径 | 说明 | 权限 |
|------|------|------|------|
| POST | `/data` | 上传传感器数据 | 已认证 |
| GET | `/data` | 查询传感器数据 | 已认证 |
| GET | `/sensors` | 获取传感器列表 | 已认证 |
| POST | `/sensors` | 新增传感器 | admin |
| GET | `/sensors/:id` | 获取传感器详情 | 已认证 |
| PUT | `/sensors/:id` | 更新传感器 | admin |
| DELETE | `/sensors/:id` | 删除传感器 | admin |
| GET | `/hazards` | 获取危险源列表 | 已认证 |
| POST | `/hazards` | 新增危险源 | admin |
| GET | `/hazards/:id` | 获取危险源详情 | 已认证 |
| PUT | `/hazards/:id` | 更新危险源 | admin |
| DELETE | `/hazards/:id` | 删除危险源 | admin |
| GET | `/alerts` | 获取告警列表 | 已认证 |
| GET | `/alerts/:id` | 获取告警详情 | 已认证 |
| PUT | `/alerts/:id/acknowledge` | 确认告警 | 已认证 |
| PUT | `/alerts/:id/resolve` | 解决告警 | 已认证 |
| GET | `/control-signals` | 获取控制信号列表 | 已认证 |
| GET | `/control-signals/:id` | 获取控制信号详情 | 已认证 |
| GET | `/work-orders` | 获取工单列表 | 已认证 |
| GET | `/work-orders/:id` | 获取工单详情 | 已认证 |
| GET | `/overview/stats` | 获取统计概览 | 已认证 |

### 巡检接口 (`/api/v1/inspection`)

| 方法 | 路径 | 说明 | 权限 |
|------|------|------|------|
| POST | `/work-orders/:id/submit` | 提交巡检结果 | inspector |
| GET | `/work-orders` | 获取工单列表 | 已认证 |
| GET | `/work-orders/:id` | 获取工单详情 | 已认证 |
| PUT | `/work-orders/:id/assign` | 分配工单 | admin |
| PUT | `/work-orders/:id/escalate` | 升级工单 | admin |
| GET | `/hidden-dangers` | 获取隐患列表 | 已认证 |
| GET | `/hidden-dangers/:id` | 获取隐患详情 | 已认证 |
| PUT | `/hidden-dangers/:id/rectify` | 提交整改结果 | 已认证 |
| PUT | `/hidden-dangers/:id/verify` | 验收验证 | safety_manager |
| GET | `/stats` | 获取巡检统计 | 已认证 |

### 人员定位接口 (`/api/v1/personnel`)

| 方法 | 路径 | 说明 | 权限 |
|------|------|------|------|
| POST | `/location` | 上报位置 | 已认证 |
| POST | `/sos` | SOS呼救 | 已认证 |
| GET | `/realtime` | 获取实时位置 | admin/safety_manager |
| GET | `/trajectory/:userId` | 查询轨迹 | admin/safety_manager |
| GET | `/zone-stats` | 获取区域统计 | admin/safety_manager |
| GET | `/alerts` | 获取人员告警 | admin/safety_manager |
| PUT | `/alerts/:id/acknowledge` | 确认告警 | admin/safety_manager |
| GET | `/users` | 获取用户列表 | admin |
| POST | `/users` | 新增用户 | admin |
| PUT | `/users/:id` | 更新用户 | admin |
| DELETE | `/users/:id` | 删除用户 | admin |
| GET | `/zones` | 获取区域列表 | 已认证 |
| POST | `/zones` | 新增区域 | admin |
| PUT | `/zones/:id` | 更新区域 | admin |
| DELETE | `/zones/:id` | 删除区域 | admin |

### 车辆管理接口 (`/api/v1/vehicles`)

| 方法 | 路径 | 说明 | 权限 |
|------|------|------|------|
| POST | `/reservations` | 申请预约 | 已认证 |
| GET | `/reservations` | 获取预约列表 | 已认证 |
| PUT | `/reservations/:id/approve` | 审批预约 | admin |
| PUT | `/reservations/:id/reject` | 拒绝预约 | admin |
| POST | `/checkin` | 入园登记 | gate_security |
| POST | `/checkout` | 出园登记 | gate_security |
| PUT | `/location` | 更新车辆位置 | 已认证 |
| POST | `/violations` | 记录违规 | admin |
| GET | `/violations` | 获取违规记录 | 已认证 |
| GET | `/stats` | 获取车辆统计 | admin |

### 消防设备接口 (`/api/v1/equipment`)

| 方法 | 路径 | 说明 | 权限 |
|------|------|------|------|
| POST | `/` | 新增设备 | admin |
| GET | `/` | 获取设备列表 | 已认证 |
| GET | `/:id` | 获取设备详情 | 已认证 |
| PUT | `/:id` | 更新设备 | admin |
| DELETE | `/:id` | 删除设备 | admin |
| POST | `/:id/inspection` | 记录巡检 | maintenance |
| GET | `/:id/inspections` | 获取巡检记录 | 已认证 |
| PUT | `/:id/maintenance-complete` | 完成维保 | maintenance |
| GET | `/status/check` | 检查设备状态 | admin |
| GET | `/maintenance-work-orders` | 获取维保工单 | maintenance/admin |

### 演练管理接口 (`/api/v1/drills`)

| 方法 | 路径 | 说明 | 权限 |
|------|------|------|------|
| GET | `/recommended-subjects` | 获取推荐科目 | 已认证 |
| GET | `/recommended-plan/:subject` | 获取推荐方案 | 已认证 |
| POST | `/` | 创建演练 | admin/safety_manager |
| GET | `/` | 获取演练列表 | 已认证 |
| GET | `/stats` | 获取演练统计 | admin |
| GET | `/:drillId` | 获取演练详情 | 已认证 |
| PUT | `/:drillId/start` | 开始演练 | admin/safety_manager |
| PUT | `/:drillId/end` | 结束演练并评估 | admin/safety_manager |

### 报告接口 (`/api/v1/reports`)

| 方法 | 路径 | 说明 | 权限 |
|------|------|------|------|
| POST | `/generate` | 手动生成报告 | admin/safety_manager |
| GET | `/` | 获取报告列表 | 已认证 |
| GET | `/:reportId` | 获取报告详情 | 已认证 |
| GET | `/:reportId/export` | 导出单份报告Excel | 已认证 |
| GET | `/export/custom` | 自定义时间范围导出 | 已认证 |

### 通知接口 (`/api/v1/notifications`)

| 方法 | 路径 | 说明 | 权限 |
|------|------|------|------|
| GET | `/` | 获取通知列表 | 已认证 |
| GET | `/unread/count` | 获取未读数量 | 已认证 |
| PUT | `/:notificationId/read` | 标记已读 | 已认证 |
| PUT | `/read-all` | 全部标记已读 | 已认证 |
| DELETE | `/:notificationId` | 删除通知 | 已认证 |
| GET | `/settings` | 获取通知设置 | 已认证 |
| PUT | `/settings` | 更新通知设置 | 已认证 |

## WebSocket实时推送

### 连接方式

```javascript
const socket = io('ws://localhost:3000', {
  auth: {
    token: 'YOUR_JWT_TOKEN'
  }
});
```

### 订阅频道

- `alerts` - 预警通知
- `workOrders` - 工单状态更新
- `personnelAlerts` - 人员告警
- `drillNotifications` - 演练通知
- `notifications` - 通用通知

### 消息格式示例

```javascript
socket.on('alerts', (alert) => {
  console.log('收到告警:', alert);
});

socket.on('workOrders', (order) => {
  console.log('工单更新:', order);
});
```

## 用户角色说明

| 角色 | 说明 |
|------|------|
| admin | 系统管理员，拥有所有权限 |
| safety_manager | 安全主管，负责安全管理和审批 |
| inspector | 巡检员，负责现场巡检和隐患上报 |
| maintenance | 维保人员，负责设备维护 |
| gate_security | 门岗，负责车辆入出园登记 |
| worker | 普通员工，可查看通知和上报位置 |

## 数据模型核心字段

### User (用户)
- `username`, `password`, `realName`, `phone`, `email`
- `role`: 用户角色
- `skills`: 技能列表
- `currentLocation`: 当前位置
- `lastActiveTime`: 最后活跃时间

### Hazard (危险源)
- `name`, `code`, `type`, `location`
- `material`: 物料信息（名称、危险等级、闪点、爆炸极限）
- `thresholds`: 各参数阈值（温度、压力、液位）
- `safetyLevel`: 当前安全等级 (safe/warning/danger/critical)

### Sensor (传感器)
- `code`, `type`, `hazardId`
- `location`: 安装位置
- `parameters`: 监测参数（温度、压力、液位等）

### Alert (告警)
- `type`, `level` (yellow/orange/red)
- `hazardId`, `sensorId`
- `threshold`, `actualValue`
- `status` (pending/acknowledged/resolved)

### WorkOrder (工单)
- `type` (emergency/inspection/maintenance)
- `status` (pending/assigned/in_progress/completed/escalated)
- `priority`, `assigneeId`
- `deadline`, `escalatedAt`

### Zone (区域)
- `name`, `code`, `type` (normal/high_risk/restricted)
- `riskLevel`, `authorizedRoles`
- `geometry`: 区域边界（GeoJSON Polygon）

## 安全机制

1. **JWT认证**: 所有API接口使用JWT token验证
2. **角色权限控制**: 基于角色的访问控制(RBAC)
3. **密码加密**: bcryptjs加密存储
4. **速率限制**: API接口限流，防止恶意请求
5. **安全头**: Helmet设置各种HTTP安全头
6. **输入清洗**: mongoSanitize和xss-clean防止注入攻击
7. **CORS**: 跨域资源共享配置

## 定时任务

| 任务 | 执行频率 | 说明 |
|------|----------|------|
| 生成每日安全报告 | 每日 00:00 | 自动生成前一天的安全运营报告 |
| 检查消防设备状态 | 每日 09:00 | 检查即将过期和压力异常的设备 |
| 检查超时工单 | 每30分钟 | 自动升级超时未处理的工单 |
| 检查人员静止状态 | 每5分钟 | 检测静止超10分钟的人员并告警 |

## Excel导出说明

日报导出包含9个工作表：
1. **报告概览** - 基本信息和安全评分
2. **告警统计** - 各级别告警分布和响应时长
3. **工单统计** - 各类型工单处理情况
4. **隐患统计** - 隐患整改率和分类统计
5. **人员统计** - 人员定位和异常告警
6. **设备统计** - 设备完好率和维保情况
7. **车辆统计** - 车辆入园和违规记录
8. **演练统计** - 演练完成情况和评分
9. **智能建议** - 基于数据分析的改进建议

## 常见问题

### 1. 如何修改预警阈值？
在危险源管理中编辑对应危险源的thresholds字段。

### 2. 如何调整自动派单规则？
修改 `services/safetyAlertService.js` 中的 `findNearestInspector` 方法。

### 3. 如何添加新的传感器类型？
在 `models/Sensor.js` 的type枚举中添加新类型。

### 4. 如何自定义Excel导出模板？
修改 `services/dailyReportService.js` 中的 `exportToExcel` 方法。

## 开发规范

- 遵循RESTful API设计规范
- 所有错误使用AppError类抛出
- 使用Winston记录日志，禁止使用console.log
- 业务逻辑放在services层，routes只做请求转发
- 数据库操作使用Mongoose，禁止直接拼接SQL

## 许可证

MIT License
