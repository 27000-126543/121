const mongoose = require('mongoose');
const { Drill, User, Alert, HiddenDanger, DailyReport } = require('../models');
const { generateDrillId, generateReportId } = require('../utils/helpers');
const notificationService = require('./notificationService');
const { getWebSocket } = require('../sockets/websocket');
const logger = require('../utils/logger');

class DrillService {
  getSeasonalRisk(month = new Date().getMonth() + 1) {
    const seasonalRisks = {
      1: { risks: ['fire', 'frostbite'], season: '冬季' },
      2: { risks: ['fire', 'frostbite'], season: '冬季' },
      3: { risks: ['fire', 'toxic_leak', 'spring_flood'], season: '春季' },
      4: { risks: ['toxic_leak', 'dust_explosion'], season: '春季' },
      5: { risks: ['toxic_leak', 'dust_explosion'], season: '春季' },
      6: { risks: ['high_temp', 'fire', 'lightning'], season: '夏季' },
      7: { risks: ['high_temp', 'fire', 'lightning', 'flood'], season: '夏季' },
      8: { risks: ['high_temp', 'fire', 'typhoon'], season: '夏季' },
      9: { risks: ['fire', 'toxic_leak'], season: '秋季' },
      10: { risks: ['fire', 'toxic_leak'], season: '秋季' },
      11: { risks: ['fire', 'frostbite'], season: '秋季' },
      12: { risks: ['fire', 'frostbite'], season: '冬季' }
    };
    return seasonalRisks[month] || seasonalRisks[1];
  }

  async getRecommendedSubjects(zone) {
    const now = new Date();
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    
    const seasonalInfo = this.getSeasonalRisk();

    const recentAlerts = await Alert.find({
      createdAt: { $gte: lastMonth },
      level: { $in: ['orange', 'red'] },
      ...(zone && { 'location.zone': zone })
    });

    const recentDangers = await HiddenDanger.find({
      createdAt: { $gte: lastMonth },
      severity: { $in: ['major', 'critical'] },
      ...(zone && { zone })
    });

    const alertTypes = [...new Set(recentAlerts.map(a => a.type))];
    const dangerTypes = [...new Set(recentDangers.map(d => d.type))];

    const subjectRecommendations = [];

    for (const risk of seasonalInfo.risks) {
      const subjectMap = {
        fire: {
          subject: 'fire_suppression',
          name: '消防灭火演练',
          description: `${seasonalInfo.season}火灾风险较高，开展消防灭火演练`,
          priority: 'high'
        },
        frostbite: {
          subject: 'frostbite_responder',
          name: '低温冻伤急救演练',
          description: `${seasonalInfo.season}低温天气，开展低温冻伤急救演练`,
          priority: 'medium'
        },
        toxic_leak: {
          subject: 'toxic_leak_response',
          name: '有毒气体泄漏应急演练',
          description: `${seasonalInfo.season}化工生产活跃，开展有毒气体泄漏应急演练`,
          priority: 'high'
        },
        spring_flood: {
          subject: 'flood_prevention',
          name: '春季防汛演练',
          description: '春汛期间，开展防汛应急演练',
          priority: 'medium'
        },
        dust_explosion: {
          subject: 'dust_explosion_prevention',
          name: '粉尘爆炸预防与处置演练',
          description: `${seasonalInfo.season}干燥多风，开展粉尘爆炸预防与处置演练`,
          priority: 'high'
        },
        high_temp: {
          subject: 'heat_stroke_response',
          name: '高温中暑急救演练',
          description: `${seasonalInfo.season}高温天气，开展高温中暑急救演练`,
          priority: 'medium'
        },
        lightning: {
          subject: 'lightning_protection',
          name: '雷击事故应急演练',
          description: `${seasonalInfo.season}雷雨季节，开展雷击事故应急演练`,
          priority: 'medium'
        },
        flood: {
          subject: 'flood_response',
          name: '洪涝灾害应急演练',
          description: `${seasonalInfo.season}主汛期，开展洪涝灾害应急演练`,
          priority: 'high'
        },
        typhoon: {
          subject: 'typhoon_response',
          name: '台风防御应急演练',
          description: `${seasonalInfo.season}台风季节，开展台风防御应急演练`,
          priority: 'high'
        }
      };

      if (subjectMap[risk]) {
        subjectRecommendations.push(subjectMap[risk]);
      }
    }

    if (alertTypes.includes('hazard') || dangerTypes.includes('process')) {
      subjectRecommendations.push({
        subject: 'hazard_release',
        name: '危险源泄漏应急处置演练',
        description: '近期有多起危险源相关告警，建议开展泄漏应急处置演练',
        priority: 'high'
      });
    }

    if (alertTypes.includes('personnel') || dangerTypes.includes('electrical')) {
      subjectRecommendations.push({
        subject: 'electrical_shock_response',
        name: '触电急救演练',
        description: '近期有人员安全相关事件，建议开展触电急救演练',
        priority: 'medium'
      });
    }

    subjectRecommendations.push({
      subject: 'emergency_evacuation',
      name: '紧急疏散演练',
      description: '定期开展紧急疏散演练，提升人员应急逃生能力',
      priority: 'medium'
    });

    subjectRecommendations.push({
      subject: 'first_aid',
      name: '现场急救技能演练',
      description: '开展现场急救技能演练，提升自救互救能力',
      priority: 'medium'
    });

    const uniqueSubjects = [];
    const seen = new Set();
    for (const s of subjectRecommendations) {
      if (!seen.has(s.subject)) {
        seen.add(s.subject);
        uniqueSubjects.push(s);
      }
    }

    return uniqueSubjects.sort((a, b) => {
      const priorityOrder = { high: 0, medium: 1, low: 2 };
      return priorityOrder[a.priority] - priorityOrder[b.priority];
    });
  }

  async getRecommendedPlan(subject, zone) {
    const plans = {
      fire_suppression: {
        subject: 'fire_suppression',
        name: '消防灭火演练方案',
        objectives: [
          '掌握灭火器、消火栓的正确使用方法',
          '熟悉初期火灾扑救流程',
          '提升团队协同灭火能力'
        ],
        steps: [
          { order: 1, content: '演练前动员与安全交底', duration: 15 },
          { order: 2, content: '灭火器使用理论讲解', duration: 20 },
          { order: 3, content: '消火栓使用实操训练', duration: 30 },
          { order: 4, content: '模拟初期火灾扑救演练', duration: 30 },
          { order: 5, content: '演练总结与讲评', duration: 15 }
        ],
        equipment: ['干粉灭火器', '消火栓', '水带', '水枪', '防火服', '防毒面具'],
        safetyPrecautions: [
          '演练前检查所有消防设备状态',
          '划定演练警戒区域，禁止无关人员进入',
          '落实专人负责安全监护',
          '备足应急医疗物资'
        ]
      },
      toxic_leak_response: {
        subject: 'toxic_leak_response',
        name: '有毒气体泄漏应急处置方案',
        objectives: [
          '掌握有毒气体泄漏检测方法',
          '熟练穿戴个人防护装备',
          '掌握泄漏应急处置流程'
        ],
        steps: [
          { order: 1, content: '演练动员与任务分工', duration: 15 },
          { order: 2, content: '防护装备穿戴训练', duration: 25 },
          { order: 3, content: '泄漏点检测与定位', duration: 20 },
          { order: 4, content: '泄漏封堵实操演练', duration: 35 },
          { order: 5, content: '人员疏散与现场警戒', duration: 20 },
          { order: 6, content: '演练总结讲评', duration: 15 }
        ],
        equipment: ['正压式呼吸器', '防化服', '有毒气体检测仪', '堵漏工具', '警戒带'],
        safetyPrecautions: [
          '确保防护装备完好有效',
          '设置风向标，正确选择疏散方向',
          '设立洗消站，参演人员事后洗消',
          '安排应急医疗人员待命'
        ]
      },
      emergency_evacuation: {
        subject: 'emergency_evacuation',
        name: '紧急疏散演练方案',
        objectives: [
          '熟悉紧急疏散路线和集合点',
          '掌握火场逃生基本技能',
          '提升应急疏散组织能力'
        ],
        steps: [
          { order: 1, content: '演练前动员与路线讲解', duration: 15 },
          { order: 2, content: '模拟火警信号发布', duration: 5 },
          { order: 3, content: '人员紧急疏散', duration: 15 },
          { order: 4, content: '集合点人员清点', duration: 10 },
          { order: 5, content: '演练总结讲评', duration: 15 }
        ],
        equipment: ['应急广播', '哨子', '手电筒', '疏散指示牌', '急救箱'],
        safetyPrecautions: [
          '提前发布演练通知，避免引起恐慌',
          '在关键节点安排引导人员',
          '确保疏散通道畅通无阻',
          '关注体弱人员疏散安全'
        ]
      },
      first_aid: {
        subject: 'first_aid',
        name: '现场急救技能演练方案',
        objectives: [
          '掌握心肺复苏（CPR）操作技能',
          '掌握伤口包扎和止血方法',
          '了解骨折固定和搬运要点'
        ],
        steps: [
          { order: 1, content: '急救理论知识讲解', duration: 30 },
          { order: 2, content: '心肺复苏实操训练', duration: 40 },
          { order: 3, content: '伤口包扎与止血训练', duration: 30 },
          { order: 4, content: '骨折固定与搬运训练', duration: 30 },
          { order: 5, content: '考核与总结', duration: 20 }
        ],
        equipment: ['心肺复苏模拟人', '急救包', '绷带', '三角巾', '夹板', '颈托'],
        safetyPrecautions: [
          '实操训练时注意力度控制',
          '骨折固定训练避免造成二次伤害',
          '保持训练场地清洁卫生'
        ]
      },
      heat_stroke_response: {
        subject: 'heat_stroke_response',
        name: '高温中暑急救演练方案',
        objectives: [
          '识别中暑症状和类型',
          '掌握中暑现场急救方法',
          '了解高温作业防护要点'
        ],
        steps: [
          { order: 1, content: '中暑防治知识讲解', duration: 20 },
          { order: 2, content: '中暑模拟现场处置', duration: 30 },
          { order: 3, content: '物理降温实操训练', duration: 25 },
          { order: 4, content: '重症中暑转运演练', duration: 20 },
          { order: 5, content: '总结讲评', duration: 15 }
        ],
        equipment: ['降温毯', '冰袋', '体温计', '血压计', '急救箱', '防暑药品'],
        safetyPrecautions: [
          '模拟中暑场景避免真实中暑',
          '准备充足饮用水',
          '控制训练强度，适时休息'
        ]
      },
      frostbite_responder: {
        subject: 'frostbite_responder',
        name: '低温冻伤急救演练方案',
        objectives: [
          '识别冻伤程度和症状',
          '掌握冻伤复温处理方法',
          '了解低温作业防护知识'
        ],
        steps: [
          { order: 1, content: '冻伤防治知识讲解', duration: 20 },
          { order: 2, content: '冻伤程度判断训练', duration: 25 },
          { order: 3, content: '温水复温实操训练', duration: 30 },
          { order: 4, content: '冻伤伤员转运演练', duration: 20 },
          { order: 5, content: '总结讲评', duration: 15 }
        ],
        equipment: ['温水桶', '温度计', '无菌敷料', '毛毯', '急救箱'],
        safetyPrecautions: [
          '复温水温严格控制在38-42℃',
          '避免按摩冻伤部位',
          '注意全身保暖'
        ]
      },
      electrical_shock_response: {
        subject: 'electrical_shock_response',
        name: '触电急救演练方案',
        objectives: [
          '掌握触电脱离电源方法',
          '熟练掌握心肺复苏术',
          '了解用电安全知识'
        ],
        steps: [
          { order: 1, content: '触电急救理论知识讲解', duration: 20 },
          { order: 2, content: '脱离电源操作训练', duration: 20 },
          { order: 3, content: '心肺复苏实操训练', duration: 40 },
          { order: 4, content: '综合模拟演练', duration: 25 },
          { order: 5, content: '总结讲评', duration: 15 }
        ],
        equipment: ['绝缘棒', '绝缘手套', '心肺复苏模拟人', '急救箱'],
        safetyPrecautions: [
          '断电操作确保安全',
          '使用绝缘工具进行训练',
          '禁止用潮湿的手接触电器'
        ]
      },
      flood_response: {
        subject: 'flood_response',
        name: '洪涝灾害应急演练方案',
        objectives: [
          '掌握洪涝灾害避险要点',
          '熟悉物资转移流程',
          '提升应急抢险能力'
        ],
        steps: [
          { order: 1, content: '演练动员与任务部署', duration: 15 },
          { order: 2, content: '防洪物资检查与准备', duration: 20 },
          { order: 3, content: '重要物资转移演练', duration: 30 },
          { order: 4, content: '排水抢险实操', duration: 35 },
          { order: 5, content: '被困人员救援演练', duration: 25 },
          { order: 6, content: '总结讲评', duration: 15 }
        ],
        equipment: ['沙袋', '水泵', '救生衣', '救生艇', '手电筒', '应急通讯设备'],
        safetyPrecautions: [
          '关注演练期间天气变化',
          '涉水作业做好防滑措施',
          '设立安全观察员',
          '确保救援装备完好'
        ]
      },
      lightning_protection: {
        subject: 'lightning_protection',
        name: '雷击事故应急演练方案',
        objectives: [
          '了解雷电防护知识',
          '掌握雷击应急处置流程',
          '熟练雷击伤员急救方法'
        ],
        steps: [
          { order: 1, content: '雷电防护知识培训', duration: 25 },
          { order: 2, content: '雷击预警响应演练', duration: 20 },
          { order: 3, content: '设备紧急断电操作', duration: 20 },
          { order: 4, content: '雷击伤员急救演练', duration: 30 },
          { order: 5, content: '总结讲评', duration: 15 }
        ],
        equipment: ['雷电预警系统', '绝缘工具', '心肺复苏模拟人', '急救箱'],
        safetyPrecautions: [
          '避免在雷雨天气进行户外演练',
          '断电操作严格执行规程',
          '确保防雷设施完好有效'
        ]
      },
      dust_explosion_prevention: {
        subject: 'dust_explosion_prevention',
        name: '粉尘爆炸预防与处置演练方案',
        objectives: [
          '了解粉尘爆炸原理和条件',
          '掌握粉尘清理作业规范',
          '掌握初期粉尘爆炸火灾扑救方法'
        ],
        steps: [
          { order: 1, content: '粉尘防爆知识培训', duration: 30 },
          { order: 2, content: '粉尘清理作业实操', duration: 30 },
          { order: 3, content: '粉尘浓度检测训练', duration: 25 },
          { order: 4, content: '初期火灾扑救演练', duration: 25 },
          { order: 5, content: '总结讲评', duration: 15 }
        ],
        equipment: ['防爆吸尘器', '粉尘浓度检测仪', '惰性气体灭火装置', '个人防护装备'],
        safetyPrecautions: [
          '清理作业使用防爆工具',
          '作业区域禁止动火',
          '确保通风系统正常运行',
          '设置静电消除装置'
        ]
      },
      leak_sealing: {
        subject: 'leak_sealing',
        name: '带压堵漏应急演练方案',
        objectives: [
          '掌握常用堵漏方法',
          '熟练使用堵漏工具',
          '提升带压堵漏实战能力'
        ],
        steps: [
          { order: 1, content: '堵漏技术理论培训', duration: 25 },
          { order: 2, content: '堵漏工具使用训练', duration: 30 },
          { order: 3, content: '模拟泄漏点处置', duration: 40 },
          { order: 4, content: '综合应急演练', duration: 30 },
          { order: 5, content: '总结讲评', duration: 15 }
        ],
        equipment: ['堵漏枪', '密封胶', '钢带拉紧器', '夹具', '个人防护装备'],
        safetyPrecautions: [
          '作业前进行风险评估',
          '确保防护装备佩戴齐全',
          '设置应急疏散通道',
          '安排专人监护'
        ]
      },
      typhoon_response: {
        subject: 'typhoon_response',
        name: '台风防御应急演练方案',
        objectives: [
          '掌握台风防御准备要点',
          '熟悉设备加固和物资转移流程',
          '提升台风后恢复能力'
        ],
        steps: [
          { order: 1, content: '台风防御知识培训', duration: 20 },
          { order: 2, content: '设备设施加固演练', duration: 30 },
          { order: 3, content: '重要物资转移', duration: 25 },
          { order: 4, content: '人员紧急避险', duration: 20 },
          { order: 5, content: '灾后排险与恢复', duration: 30 },
          { order: 6, content: '总结讲评', duration: 15 }
        ],
        equipment: ['加固绳索', '防水布', '沙袋', '应急照明', '通讯设备'],
        safetyPrecautions: [
          '关注气象预报，合理安排演练时间',
          '高空作业系好安全带',
          '加固作业专人检查',
          '确保避难点安全可靠'
        ]
      },
      flood_prevention: {
        subject: 'flood_prevention',
        name: '春季防汛演练方案',
        objectives: [
          '掌握防汛设施检查方法',
          '熟悉防汛物资储备和使用',
          '提升汛期应急处置能力'
        ],
        steps: [
          { order: 1, content: '防汛知识培训', duration: 20 },
          { order: 2, content: '防汛设施检查演练', duration: 25 },
          { order: 3, content: '沙袋堆砌训练', duration: 30 },
          { order: 4, content: '应急排水演练', duration: 30 },
          { order: 5, content: '总结讲评', duration: 15 }
        ],
        equipment: ['沙袋', '水泵', '铁铲', '雨衣雨鞋', '手电筒'],
        safetyPrecautions: [
          '检查堤坝、排水口等设施安全',
          '注意作业人员防滑保护',
          '确保应急通讯畅通'
        ]
      },
      hazard_release: {
        subject: 'hazard_release',
        name: '危险源泄漏应急处置演练方案',
        objectives: [
          '掌握危险源泄漏应急响应流程',
          '熟练使用检测和堵漏设备',
          '提升多部门协同处置能力'
        ],
        steps: [
          { order: 1, content: '演练动员与任务分工', duration: 15 },
          { order: 2, content: '泄漏报警与先期处置', duration: 20 },
          { order: 3, content: '危险区域检测与警戒', duration: 20 },
          { order: 4, content: '泄漏点封堵作业', duration: 40 },
          { order: 5, content: '人员疏散与医疗救护', duration: 25 },
          { order: 6, content: '现场洗消与处置', duration: 25 },
          { order: 7, content: '演练总结讲评', duration: 20 }
        ],
        equipment: ['可燃气体检测仪', '有毒气体检测仪', '个人防护装备', '堵漏工具', '洗消设备', '警戒器材'],
        safetyPrecautions: [
          '演练前进行全面安全交底',
          '所有参演人员佩戴个人防护装备',
          '设立现场指挥部，统一指挥',
          '安排应急医疗人员全程待命',
          '洗消作业确保人员安全'
        ]
      }
    };

    return plans[subject] || plans.emergency_evacuation;
  }

  async allocateParticipants(drillData, zone) {
    const { subject, participantCount } = drillData;
    
    const rolesMap = {
      fire_suppression: ['firefighter', 'safety_manager', 'operator', 'medical'],
      toxic_leak_response: ['safety_manager', 'firefighter', 'operator', 'maintenance', 'medical'],
      emergency_evacuation: ['safety_manager', 'guard', 'operator', 'inspector', 'medical'],
      first_aid: ['medical', 'safety_manager', 'operator', 'inspector'],
      heat_stroke_response: ['medical', 'safety_manager', 'operator'],
      frostbite_responder: ['medical', 'safety_manager', 'operator'],
      electrical_shock_response: ['medical', 'safety_manager', 'electrician', 'operator'],
      flood_response: ['safety_manager', 'maintenance', 'operator', 'guard', 'medical'],
      lightning_protection: ['safety_manager', 'electrician', 'operator', 'medical'],
      dust_explosion_prevention: ['safety_manager', 'operator', 'firefighter', 'maintenance'],
      leak_sealing: ['maintenance', 'safety_manager', 'operator', 'firefighter'],
      typhoon_response: ['safety_manager', 'maintenance', 'operator', 'guard', 'medical'],
      flood_prevention: ['safety_manager', 'maintenance', 'operator', 'guard'],
      spill_response: ['safety_manager', 'maintenance', 'operator', 'firefighter', 'medical'],
      confined_space: ['safety_manager', 'operator', 'firefighter', 'medical', 'maintenance']
    };

    const requiredRoles = rolesMap[subject] || ['safety_manager', 'operator', 'medical'];
    const participants = [];

    for (const role of requiredRoles) {
      const query = {
        role,
        status: 'active',
        ...(zone && { zone })
      };

      const users = await User.find(query)
        .select('_id realName role phone skills')
        .limit(Math.ceil(participantCount / requiredRoles.length) + 1);

      participants.push(...users.map(u => ({
        userId: u._id,
        name: u.realName,
        role: u.role,
        phone: u.phone
      })));
    }

    if (participants.length < participantCount) {
      const additionalUsers = await User.find({
        status: 'active',
        _id: { $nin: participants.map(p => p.userId) },
        ...(zone && { zone })
      })
        .select('_id realName role phone')
        .limit(participantCount - participants.length);

      participants.push(...additionalUsers.map(u => ({
        userId: u._id,
        name: u.realName,
        role: u.role,
        phone: u.phone
      })));
    }

    const observers = await User.find({
      role: { $in: ['safety_manager', 'admin'] },
      status: 'active',
      _id: { $nin: participants.map(p => p.userId) }
    }).select('_id realName role phone').limit(5);

    return {
      participants: participants.slice(0, participantCount),
      observers: observers.map(o => ({
        userId: o._id,
        name: o.realName,
        role: o.role,
        phone: o.phone
      }))
    };
  }

  async createDrill(drillData, creatorId) {
    const {
      name, subject, description, zone, location,
      plannedStartTime, plannedEndTime, participantCount
    } = drillData;

    const seasonalInfo = this.getSeasonalRisk();

    let plan = drillData.plan;
    if (!plan) {
      plan = await this.getRecommendedPlan(subject, zone);
    }

    let participantInfo;
    if (drillData.participants) {
      participantInfo = {
        participants: drillData.participants,
        observers: drillData.observers || []
      };
    } else {
      participantInfo = await this.allocateParticipants(drillData, zone);
    }

    const drill = new Drill({
      drillId: generateDrillId(),
      name,
      subject,
      description,
      type: 'planned',
      level: plan.priority === 'high' ? 'important' : 'normal',
      zone,
      location,
      plannedStartTime: new Date(plannedStartTime),
      plannedEndTime: new Date(plannedEndTime),
      plan,
      participants: participantInfo.participants,
      observers: participantInfo.observers,
      createdBy: creatorId,
      status: 'pending',
      seasonalInfo
    });

    await drill.save();

    const allParticipants = [...participantInfo.participants, ...participantInfo.observers];
    
    for (const participant of allParticipants) {
      await notificationService.createNotification({
        type: 'drill',
        priority: 'medium',
        title: '应急演练通知',
        content: `您被安排参加"${name}"演练，时间：${new Date(plannedStartTime).toLocaleString('zh-CN')}，地点：${location}`,
        relatedId: drill._id,
        relatedType: 'Drill',
        recipients: [participant.userId],
        channels: ['websocket', 'push', 'sms'],
        actionRequired: true
      });
    }

    const safetyManagers = await User.find({
      role: { $in: ['safety_manager', 'admin'] },
      status: 'active'
    }).select('_id');

    for (const manager of safetyManagers) {
      if (!allParticipants.some(p => p.userId.toString() === manager._id.toString())) {
        await notificationService.createNotification({
          type: 'drill',
          priority: 'low',
          title: '新演练计划创建',
          content: `新的应急演练"${name}"已创建，请知悉`,
          relatedId: drill._id,
          relatedType: 'Drill',
          recipients: [manager._id],
          channels: ['websocket', 'push']
        });
      }
    }

    const ws = getWebSocket();
    ws.sendDrillNotification(drill, 'created');

    logger.info(`Drill ${drill.drillId} created: ${name}`);
    return drill;
  }

  async startDrill(drillId, operatorId) {
    const drill = await Drill.findOne({ drillId });
    if (!drill) {
      throw new Error('Drill not found');
    }

    if (drill.status !== 'pending') {
      throw new Error('Drill is not in pending status');
    }

    drill.status = 'in_progress';
    drill.actualStartTime = new Date();
    drill.startedBy = operatorId;
    await drill.save();

    const allRecipients = [...drill.participants, ...drill.observers];
    for (const recipient of allRecipients) {
      await notificationService.createNotification({
        type: 'drill',
        priority: 'high',
        title: '演练开始通知',
        content: `"${drill.name}"演练已正式开始，请立即到位`,
        relatedId: drill._id,
        relatedType: 'Drill',
        recipients: [recipient.userId],
        channels: ['websocket', 'push', 'sms']
      });
    }

    const ws = getWebSocket();
    ws.sendDrillNotification(drill, 'started');

    return drill;
  }

  async endDrill(drillId, operatorId, evaluationData) {
    const drill = await Drill.findOne({ drillId });
    if (!drill) {
      throw new Error('Drill not found');
    }

    if (drill.status !== 'in_progress') {
      throw new Error('Drill is not in progress');
    }

    drill.status = 'completed';
    drill.actualEndTime = new Date();
    drill.endedBy = operatorId;

    const duration = drill.actualEndTime - drill.actualStartTime;
    const plannedDuration = drill.plannedEndTime - drill.plannedStartTime;

    const actualParticipants = evaluationData.actualParticipants || drill.participants.map(p => p.userId);

    const evaluation = {
      reportId: generateReportId(),
      generatedAt: new Date(),
      generatedBy: operatorId,
      duration,
      plannedDuration,
      participationRate: drill.participants.length > 0
        ? (actualParticipants.length / drill.participants.length * 100).toFixed(1)
        : 0,
      objectiveCompletion: evaluationData.objectiveCompletion || 0,
      responseTime: evaluationData.responseTime || 0,
      coordinationScore: evaluationData.coordinationScore || 0,
      equipmentEffectiveness: evaluationData.equipmentEffectiveness || 0,
      overallScore: evaluationData.overallScore || this.calculateOverallScore(evaluationData),
      strengths: evaluationData.strengths || [],
      weaknesses: evaluationData.weaknesses || [],
      recommendations: evaluationData.recommendations || [],
      notes: evaluationData.notes
    };

    drill.evaluation = evaluation;
    drill.actualParticipants = actualParticipants;
    drill.problems = evaluationData.problems || [];
    drill.improvementMeasures = evaluationData.improvementMeasures || [];

    await drill.save();

    const allRecipients = [...drill.participants, ...drill.observers];
    for (const recipient of allRecipients) {
      await notificationService.createNotification({
        type: 'drill',
        priority: 'medium',
        title: '演练完成通知',
        content: `"${drill.name}"演练已完成，综合评分：${evaluation.overallScore}分`,
        relatedId: drill._id,
        relatedType: 'Drill',
        recipients: [recipient.userId],
        channels: ['websocket', 'push']
      });
    }

    const safetyManagers = await User.find({
      role: { $in: ['safety_manager', 'admin'] },
      status: 'active'
    }).select('_id');

    for (const manager of safetyManagers) {
      if (!allRecipients.some(p => p.userId.toString() === manager._id.toString())) {
        await notificationService.createNotification({
          type: 'drill',
          priority: 'medium',
          title: '演练评估报告',
          content: `"${drill.name}"演练评估报告已生成，综合评分：${evaluation.overallScore}分`,
          relatedId: drill._id,
          relatedType: 'Drill',
          recipients: [manager._id],
          channels: ['websocket', 'push']
        });
      }
    }

    const ws = getWebSocket();
    ws.sendDrillNotification(drill, 'completed');

    logger.info(`Drill ${drillId} completed with score ${evaluation.overallScore}`);
    return drill;
  }

  calculateOverallScore(evaluationData) {
    const weights = {
      objectiveCompletion: 0.3,
      responseTime: 0.2,
      coordination: 0.2,
      equipmentEffectiveness: 0.15,
      safety: 0.15
    };

    let score = 0;
    for (const [key, weight] of Object.entries(weights)) {
      if (evaluationData[key] !== undefined) {
        score += evaluationData[key] * weight;
      }
    }

    return Math.round(score);
  }

  async getDrills(options = {}) {
    const { page = 1, limit = 20, status, zone, subject, startDate, endDate } = options;
    const query = {};

    if (status) query.status = status;
    if (zone) query.zone = zone;
    if (subject) query.subject = subject;
    if (startDate || endDate) {
      query.plannedStartTime = {};
      if (startDate) query.plannedStartTime.$gte = new Date(startDate);
      if (endDate) query.plannedStartTime.$lte = new Date(endDate);
    }

    const drills = await Drill.find(query)
      .sort({ plannedStartTime: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('createdBy startedBy endedBy', 'realName role');

    const total = await Drill.countDocuments(query);

    return {
      drills,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    };
  }

  async getDrillById(drillId) {
    return await Drill.findOne({ drillId })
      .populate('createdBy startedBy endedBy', 'realName role');
  }

  async getDrillStats(zone, startDate, endDate) {
    const query = {};
    if (zone) query.zone = zone;
    if (startDate || endDate) {
      query.plannedStartTime = {};
      if (startDate) query.plannedStartTime.$gte = new Date(startDate);
      if (endDate) query.plannedStartTime.$lte = new Date(endDate);
    }

    const total = await Drill.countDocuments(query);
    const pending = await Drill.countDocuments({ ...query, status: 'pending' });
    const inProgress = await Drill.countDocuments({ ...query, status: 'in_progress' });
    const completed = await Drill.countDocuments({ ...query, status: 'completed' });
    const cancelled = await Drill.countDocuments({ ...query, status: 'cancelled' });

    const completedDrills = await Drill.find({ ...query, status: 'completed' });
    const avgScore = completedDrills.length > 0
      ? completedDrills.reduce((sum, d) => sum + (d.evaluation?.overallScore || 0), 0) / completedDrills.length
      : 0;

    const bySubject = await Drill.aggregate([
      { $match: query },
      {
        $group: {
          _id: '$subject',
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }
        }
      }
    ]);

    return {
      total,
      pending,
      inProgress,
      completed,
      cancelled,
      avgScore: avgScore.toFixed(1),
      completionRate: total > 0 ? (completed / total * 100).toFixed(1) : 0,
      bySubject
    };
  }
}

module.exports = new DrillService();
