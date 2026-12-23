const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const pool = require('../db/index');

const router = express.Router();

const {principal,endpoint}=require('../../common/atomic');
router.use((req,res,next)=>{
 if(req.path==='/health')return next();
 try{
  const user=principal(req);
  if(req.method==='GET'&&req.path.split('/')[1]!==user)return res.sendStatus(403);
  next()
 }catch{return res.sendStatus(401)}
});
const CONTENT_SERVICE_URL=process.env.CONTENT_SERVICE_URL;
// GET /health
router.get('/health', (req, res) => {
  res.json({ status: "ok", service: "progress-service" });
});

// POST /progress/initialize/:userId
router.post('/initialize/:userId',endpoint(async req=>{
  const user=principal(req);
  if(req.params.userId!==user)throw Object.assign(new Error('Forbidden'),{http:403});
  await require('../../common/enroll')(pool,user);
  return {message:'progress initialized'};
}));
// GET /progress/:userId
router.get('/:userId', async (req, res) => {
  const { userId } = req.params;
  try {
    const result = await pool.query(`
      SELECT * FROM user_progress WHERE user_id = $1 ORDER BY subject_id, level_id
    `, [userId]);

    // Group by subject_id
    const subjectsMap = {};
    for (const row of result.rows) {
      if (!subjectsMap[row.subject_id]) {
        subjectsMap[row.subject_id] = {
          subject_id: row.subject_id,
          levels: []
        };
      }
      // Get level_number from content-service
      const levelsResponse = await axios.get(`${CONTENT_SERVICE_URL}/content/subjects/${row.subject_id}`);
      const level = levelsResponse.data.levels.find(l => l.id === row.level_id);
      subjectsMap[row.subject_id].levels.push({
        level_id: row.level_id,
        level_number: level ? level.level_number : null,
        status: row.status,
        xp_earned: row.xp_earned,
        completed_at: row.completed_at
      });
    }

    const subjects = Object.values(subjectsMap);
    res.json({ subjects });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /progress/:userId/subject/:subjectId
router.get('/:userId/subject/:subjectId', async (req, res) => {
  const { userId, subjectId } = req.params;
  try {
    const result = await pool.query(`
      SELECT * FROM user_progress
      WHERE user_id = $1 AND subject_id = $2
      ORDER BY level_id
    `, [userId, subjectId]);

    // Get levels from content-service
    const levelsResponse = await axios.get(`${CONTENT_SERVICE_URL}/content/subjects/${subjectId}`);
    const levels = levelsResponse.data.levels;

    const progress = levels.map(level => {
      const prog = result.rows.find(p => p.level_id === level.id);
      return {
        level_id: level.id,
        level_number: level.level_number,
        status: prog ? prog.status : 'locked',
        xp_earned: prog ? prog.xp_earned : 0,
        completed_at: prog ? prog.completed_at : null,
        answers: prog?.answers ?? []
      };
    });

    res.json({ levels: progress });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /progress/:userId/streak
router.get('/:userId/streak', async (req, res) => {
  const { userId } = req.params;
  try {
    const today = new Date();
    // Force UTC for consistent date comparisons
    const todayStr = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())).toISOString().split('T')[0];
    const yesterday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1));
    const yesterdayStr = yesterday.toISOString().split('T')[0];

    // Check activity history
    const activityResult = await pool.query(`
      SELECT activity_date, levels_completed
      FROM daily_activity
      WHERE user_id = $1
      ORDER BY activity_date DESC
    `, [userId]);

    let streakCount = 0;
    let lastActiveDate = null;
    const weekActivity = new Array(7).fill(false);

    // Activity Map based on UTC dates
    const activityMap = {};
    activityResult.rows.forEach(row => {
        // row.activity_date might come back as Date object or string depending on pg driver.
        // Convert properly to YYYY-MM-DD
        const d = new Date(row.activity_date);
        const iso = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().split('T')[0];
        activityMap[iso] = row.levels_completed > 0;
    });

    for (let i = 6; i >= 0; i--) {
      const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
      const dateStr = date.toISOString().split('T')[0];
      if (activityMap[dateStr]) {
        weekActivity[6 - i] = true;
      }
    }

    // Count consecutive from today backwards
    for (let i = 0; i <= activityResult.rows.length+1; i++) {
        const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
        const dateStr = date.toISOString().split('T')[0];
        if (activityMap[dateStr]) {
            streakCount++;
            if (!lastActiveDate) lastActiveDate = dateStr;
        } else {
            // If no activity today, it's fine, we still check yesterday for streak
            if (i === 0) continue;
            break;
        }
    }

    res.json({
      streakCount,
      lastActiveDate,
      weekActivity
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

require('./completion')(router);
module.exports=router;
