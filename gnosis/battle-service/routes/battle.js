const express = require('express');
const router = express.Router();
const pool = require('../db/index');

module.exports = (redisClient) => {
  // GET /battle/history/review/:battleId?userId=xxx
  router.get('/history/review/:battleId', async (req, res) => {
    const { battleId } = req.params;
    const userId=require('../../common/atomic').principal(req);
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    try {
      const result = await pool.query(
        `SELECT id, results, subject_name, type, created_at FROM battle_history WHERE id = $1 AND EXISTS(SELECT 1 FROM jsonb_array_elements(participants) p WHERE p->>'userId'=$2)`,
        [battleId,userId]
      );
      if (result.rows.length === 0) return res.status(404).json({ error: 'Battle not found' });
      const battle = result.rows[0];
      const results = battle.results || [];
      const playerData = results.find(p => String(p.userId) === String(userId));
      res.json({
        battleId,
        subjectName: battle.subject_name,
        type: battle.type,
        createdAt: battle.created_at,
        answers: playerData?.answers || []
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /battle/history/:userId
  router.get('/history/:userId', async (req, res) => {
    const userId=require('../../common/atomic').principal(req);
    if(req.params.userId!==userId)return res.sendStatus(403);
    try {
      const result = await pool.query(
        `SELECT id, room_code, type, subject_name, level_number,
                participants, results, winner_id, created_at
         FROM battle_history
         WHERE EXISTS (
           SELECT 1 FROM jsonb_array_elements(participants) elem
           WHERE elem->>'userId' = $1
         )
         ORDER BY created_at DESC
         LIMIT 4`,
        [String(userId)]
      );
      res.json(result.rows);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /battle/room/:roomCode
  router.get('/room/:roomCode', async (req, res) => {
    const { roomCode } = req.params;
    try {
      const roomData = await require('../helpers/room').load(redisClient,roomCode);
      if (!roomData || !roomData.type) {
        return res.status(404).json({ error: 'Room not found' });
      }

      const players = roomData.players;
      
      res.json({
        roomCode,
        status: roomData.status,
        type: roomData.type,
        playerCount: players.length,
        quizName: roomData.quiz_name,
        subjectName: roomData.subject_name
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /health
  router.get('/health', (req, res) => {
    res.json({ status: "ok", service: "battle-service" });
  });

  return router;
};
