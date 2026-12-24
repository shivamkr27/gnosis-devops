const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../db/index');

module.exports = (redisClient) => {
  router.get('/leaderboard/weekly',async(req,res)=>{
    const rows=await require('../cron/weeklyReset').ranking();
    res.json({leaderboard:rows.slice(0,20).map((r,i)=>({...r,rank:i+1}))});
  });
  // No HTTP caller may mint credit. Only the transaction owners write awards.
  router.post('/award', (req,res)=>res.sendStatus(403));

  router.get('/leaderboard/global', async (req, res) => {
    try {
      const { currentUserId } = req.query;
      
      // Fetch top 20 users by total_xp from users table
      const result = await pool.query(
        `SELECT id as user_id, username, total_xp
         FROM users
         WHERE total_xp > 0
         ORDER BY total_xp DESC,id
         LIMIT 20`
      );

      const leaderboard = result.rows.map((row, index) => ({
        rank: index + 1,
        userId: row.user_id,
        username: row.username,
        total_xp: parseInt(row.total_xp, 10)
      }));

      const response = { leaderboard };

      if (currentUserId) {
        // Get current user's rank
        const rankResult = await pool.query(
          `SELECT COUNT(*) + 1 as rank FROM users 
           WHERE total_xp > (SELECT total_xp FROM users WHERE id = $1) OR (total_xp=(SELECT total_xp FROM users WHERE id=$1) AND id<$1)`,
          [currentUserId]
        );
        if (rankResult.rows.length > 0) {
          response.currentUserRank = parseInt(rankResult.rows[0].rank, 10);
        }
      }

      res.json(response);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /xp/leaderboard/friends
  router.get('/leaderboard/friends', async (req, res) => {
    try {
      const userId=require('../../common/atomic').principal(req);
      const result=await pool.query(`SELECT id AS user_id,username,total_xp FROM users
        WHERE id=$1 OR id IN (SELECT CASE WHEN requester_id=$1 THEN receiver_id ELSE requester_id END
        FROM friendships WHERE (requester_id=$1 OR receiver_id=$1) AND status='accepted')
        ORDER BY total_xp DESC,id`,[userId]);
      const ranked = result.rows.map((row, index) => ({
        rank: index + 1,
        userId: row.user_id,
        username: row.username,
        total_xp: parseInt(row.total_xp, 10)
      }));

      res.json(ranked);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /xp/user/:userId/total
  router.get('/user/:userId/total', async (req, res) => {
    try {
      const { userId } = req.params;
      const result = await pool.query(
        `SELECT COALESCE(SUM(amount), 0) as total
         FROM xp_ledger
         WHERE user_id = $1`,
        [userId]
      );
      
      res.json({
        userId,
        totalXp: parseInt(result.rows[0].total, 10)
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /xp/user/:userId/event-total
  router.get('/user/:userId/event-total', async (req, res) => {
    try {
      const { userId } = req.params;
      const result = await pool.query(
        `SELECT COALESCE(SUM(amount), 0) as total
         FROM xp_ledger
         WHERE user_id = $1 AND scope = 'event'`,
        [userId]
      );

      res.json({
        userId,
        eventXp: parseInt(result.rows[0].total, 10)
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /xp/user/:userId/history
  router.get('/user/:userId/history', async (req, res) => {
    try {
      const { userId } = req.params;
      const result = await pool.query(
        `SELECT amount, source, scope, awarded_at
         FROM xp_ledger
         WHERE user_id = $1
         ORDER BY awarded_at DESC
         LIMIT 20`,
        [userId]
      );
      
      res.json(result.rows);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
};
