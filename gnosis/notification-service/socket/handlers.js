module.exports = (io, redisClient) => {
  io.use((socket,next)=>{
    try{
      const claims=require('jsonwebtoken').verify(socket.handshake.auth?.token,require('../../common/identity').verify,require('../../common/identity').options);
      if(!require('../../common/atomic').uuid(claims.userId))throw Error();
      socket.userId=claims.userId;
      next();
    }catch{next(Error('Authentication required'))}
  });
  io.on('connection', (socket) => {

    socket.on('user:identify', async () => {
      const userId=socket.userId;

      // Mark user online in Redis with 30s TTL
      await redisClient.set('gnosis:online:' + userId, '1', { EX: 30 });
      socket.emit('identified', { message: 'online' });
    });

    socket.on('user:heartbeat', async () => {
      const userId=socket.userId;
      // Refresh TTL every 20s from client
      await redisClient.set('gnosis:online:' + userId, '1', { EX: 30 });
    });

    socket.on('disconnect', async () => {
      if (socket.userId) {
        await redisClient.del('gnosis:online:' + socket.userId);
      }
    });

  });
};
