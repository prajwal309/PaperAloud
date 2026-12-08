import { listeningIdleMs, shortObservationMs } from "./policy";

// All state transitions for an address and paper must run on the same Redis primary.
export const listeningTransaction = `
local operation, id = ARGV[1], ARGV[2]
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local session, active, requests, votes, dedup, total, challenge = unpack(KEYS)
local day, idle, lease, lifetime = 86400000, ${listeningIdleMs}, 20000, 900000

local function rate(key, ttl)
  local n = redis.call('INCR', key)
  if n == 1 then redis.call('PEXPIRE', key, ttl) end
  return n
end

local function close(status, reason)
  redis.call('DEL', session)
  redis.call('ZREM', active, id)
  return {status, reason}
end

local function duplicate()
  return {'duplicate', 'already_credited', redis.call('GET', total) or '0'}
end

local function renew()
  redis.call('PEXPIRE', session, idle)
  redis.call('ZADD', active, now + lease, id)
  redis.call('PEXPIRE', active, lease)
end

redis.call('ZREMRANGEBYSCORE', active, '-inf', now)
if operation == 'start' then
  if redis.call('EXISTS', dedup) == 1 then return duplicate() end
  local existing = redis.call('HGET', session, 'expires')
  if existing and tonumber(existing) > now then return {'started', '', existing} end
  local attempts = rate(requests, 60000)
  if attempts > 30 then return {'limited', 'start_rate'} end
  local simultaneous = redis.call('ZCARD', active)
  if simultaneous >= 6 then return {'limited', 'active_sessions'} end
  redis.call('ZREMRANGEBYSCORE', votes, '-inf', now - 3600000)
  if simultaneous >= 3 or attempts > 10 or redis.call('ZCARD', votes) >= 12 then
    if ARGV[3] ~= '1' then return {'challenge', 'suspicious_activity'} end
    if not redis.call('SET', challenge, '1', 'PX', 120000, 'NX') then return {'invalid', 'challenge_replay'} end
    if ARGV[4] ~= '1' then return {'challenge', 'challenge_answer'} end
  end
  local expires = now + lifetime
  redis.call('HSET', session, 'issued', now, 'expires', expires, 'last', now, 'seq', 0, 'wall', 0, 'media', 0, 'duration', 0)
  renew()
  return {'started', '', tostring(expires)}
end

local state = redis.call('HMGET', session, 'issued', 'expires', 'last', 'seq', 'wall', 'media', 'duration', 'count')
if not state[1] then return {'expired', 'session_missing'} end
if tonumber(state[2]) ~= tonumber(ARGV[3]) then return {'expired', 'session_replaced'} end
if operation == 'cancel' then
  if state[8] then return {'closed'} end
  return close('closed')
end

if rate(requests, 10000) > 60 then return {'limited', 'heartbeat_rate'} end
local issued, last, seq, wall, media, duration = tonumber(state[1]), tonumber(state[3]), tonumber(state[4]), tonumber(state[5]), tonumber(state[6]), tonumber(state[7])
local nextSeq, nextWall, nextMedia, nextDuration = tonumber(ARGV[4]), tonumber(ARGV[5]), tonumber(ARGV[6]), tonumber(ARGV[7])
local threshold, weight = tonumber(ARGV[8]), tonumber(ARGV[9])
if tonumber(state[2]) <= now then return close('expired', 'token_expired') end
if nextSeq == seq and nextWall == wall and nextMedia == media and nextDuration == duration then
  if state[8] then return {'counted', '', redis.call('GET', total) or state[8]} end
  if now - last < idle then return {'pending'} end
end
if state[8] or nextSeq ~= seq + 1 then return {'replay', 'sequence'} end
if now - last >= idle then return close('expired', 'heartbeat_idle') end
if not redis.call('ZSCORE', active, id) and redis.call('ZCARD', active) >= 6 then
  return close('limited', 'active_sessions')
end
if nextWall <= wall or nextMedia <= media or nextMedia - media > (nextWall - wall) * 2 + 20 or nextMedia - media < (nextWall - wall) * 0.5 - 20 then
  return close('invalid', 'playback_progress')
end
-- Arrival gaps can compress after a delayed request. Verify against the
-- entire session clock, which keeps retransmission from adding playback time.
if nextWall > now - issued + 750 then return close('invalid', 'elapsed_time') end
if nextDuration > 0 and (nextMedia > nextDuration + 50 or nextDuration >= threshold) then
  return close('invalid', 'short_duration')
end

local verifiedWall = math.min(nextWall, now - issued)
local regular = nextSeq >= 2 and verifiedWall >= threshold
local short = now - issued >= ${shortObservationMs} and nextDuration > 0 and nextMedia * 5 >= nextDuration * 4 and verifiedWall * 2 >= nextDuration * 0.8
if regular or short then
  if not redis.call('SET', dedup, '1', 'PX', day, 'NX') then
    close('duplicate')
    return duplicate()
  end
  local increment = redis.pcall('INCRBY', total, weight)
  if type(increment) == 'table' and increment.err then
    redis.call('DEL', dedup)
    return close('unavailable', 'increment_failed')
  end
  redis.call('HSET', session, 'seq', nextSeq, 'wall', nextWall, 'media', nextMedia, 'duration', nextDuration, 'count', increment)
  redis.call('PEXPIRE', session, 90000)
  redis.call('ZREM', active, id)
  redis.call('ZADD', votes, now, id)
  redis.call('PEXPIRE', votes, 3600000)
  return {'counted', '', tostring(increment)}
end
redis.call('HSET', session, 'last', now, 'seq', nextSeq, 'wall', nextWall, 'media', nextMedia, 'duration', nextDuration)
renew()
return {'pending'}
`;
