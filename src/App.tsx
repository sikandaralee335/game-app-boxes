/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Trophy, Coins, Zap, Play, RotateCcw } from 'lucide-react';

// --- Types & Constants ---

enum GameState {
  START,
  PLAYING,
  GAME_OVER
}

enum Lane {
  LEFT = -1,
  CENTER = 0,
  RIGHT = 1
}

enum ObstacleType {
  LOW_HURDLE,
  HIGH_HURDLE,
  SIDE_WALL_LEFT,
  SIDE_WALL_CENTER,
  SIDE_WALL_RIGHT,
  SIDE_WALL_DOUBLE_LEFT, // Blocks left + center
  SIDE_WALL_DOUBLE_RIGHT, // Blocks right + center
  ENDING_HURDLE, // Massive wall with one ramp
}

interface GameObject {
  id: string;
  lane: Lane;
  z: number; // Distance from player (100 to -10)
  type: 'obstacle' | 'coin' | 'ramp';
  obstacleType?: ObstacleType;
  rampLane?: Lane; // For ending hurdles
}

const COLORS = {
  CYAN: '#06b6d4',
  PINK: '#f43f5e',
  PURPLE: '#1e293b',
  LIME: '#22d3ee',
  DARK: '#020617',
  SKY_TOP: '#020617',
  SKY_BOTTOM: '#1e1b4b',
};

const LANE_WIDTH = 250;
const HORIZON_Y = 0.35; // % of canvas height
const INITIAL_SPEED = 0.4;
const SPEED_INCREMENT = 0.00005;
const MAX_Z = 120;
const COLLISION_Z = 5;

// --- App Component ---

export default function App() {
  const [gameState, setGameState] = useState<GameState>(GameState.START);
  const [score, setScore] = useState(0);
  const [coins, setCoins] = useState(0);
  const [highScore, setHighScore] = useState(() => {
    const saved = localStorage.getItem('neon_runner_highscore');
    return saved ? parseInt(saved) : 0;
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>(null);
  
  // Game state refs (to avoid stale closures in loop)
  const gameRef = useRef({
    score: 0,
    coins: 0,
    speed: INITIAL_SPEED,
    objects: [] as GameObject[],
    playerLane: Lane.CENTER as Lane,
    targetLane: Lane.CENTER as Lane,
    currentX: 0, // Visual X position for sliding animation
    isJumping: false,
    jumpTime: 0,
    isDucking: false,
    duckTime: 0,
    lastSpawnZ: 0,
    distance: 0,
  });

  // --- Game Functions ---

  const spawnObject = useCallback(() => {
    const r = Math.random();
    const id = Math.random().toString(36).substring(7);
    const lane = [Lane.LEFT, Lane.CENTER, Lane.RIGHT][Math.floor(Math.random() * 3)];
    
    // Weighted spawning
    if (r < 0.3) {
      // Coins
      for (let i = 0; i < 5; i++) {
        gameRef.current.objects.push({
          id: id + i,
          lane,
          z: MAX_Z + i * 2,
          type: 'coin'
        });
      }
    } else if (r < 0.9) {
      // Normal Obstacles
      const typeRand = Math.random();
      let obstacleType: ObstacleType;
      
      if (typeRand < 0.2) obstacleType = ObstacleType.LOW_HURDLE;
      else if (typeRand < 0.4) obstacleType = ObstacleType.HIGH_HURDLE;
      else if (typeRand < 0.6) obstacleType = ObstacleType.SIDE_WALL_LEFT;
      else if (typeRand < 0.7) obstacleType = ObstacleType.SIDE_WALL_CENTER;
      else if (typeRand < 0.8) obstacleType = ObstacleType.SIDE_WALL_RIGHT;
      else if (typeRand < 0.9) obstacleType = ObstacleType.SIDE_WALL_DOUBLE_LEFT;
      else obstacleType = ObstacleType.SIDE_WALL_DOUBLE_RIGHT;

      gameRef.current.objects.push({
        id,
        lane,
        z: MAX_Z,
        type: 'obstacle',
        obstacleType
      });
    } else {
      // Ending Hurdle (Massive obstacle with ramp)
      const rampLane = [Lane.LEFT, Lane.CENTER, Lane.RIGHT][Math.floor(Math.random() * 3)];
      gameRef.current.objects.push({
        id,
        lane: Lane.CENTER, // Center for the wall
        z: MAX_Z + 10, // Slightly AFTER the ramp
        type: 'obstacle',
        obstacleType: ObstacleType.ENDING_HURDLE,
        rampLane
      });
      // Spawn the ramp so it reaches the player slightly before the wall
      gameRef.current.objects.push({
        id: id + '_ramp',
        lane: rampLane,
        z: MAX_Z,
        type: 'ramp'
      });
    }
  }, []);

  const update = useCallback(() => {
    const g = gameRef.current;
    
    // Update Score & Distance
    g.distance += g.speed;
    g.score = Math.floor(g.distance + g.coins * 50);
    setScore(g.score);
    setCoins(g.coins);
    
    // Increase Speed
    g.speed += SPEED_INCREMENT;

    // Player Lane Animation
    const targetX = g.targetLane * LANE_WIDTH;
    const dx = targetX - g.currentX;
    g.currentX += dx * 0.15; // Smooth sliding

    // Jump Physics
    if (g.isJumping) {
      g.jumpTime += 0.05;
      if (g.jumpTime > Math.PI) {
        g.isJumping = false;
        g.jumpTime = 0;
      }
    }

    // Ducking Physics
    if (g.isDucking) {
      g.duckTime += 1;
      if (g.duckTime > 40) { // Sliding duration
        g.isDucking = false;
        g.duckTime = 0;
      }
    }

    // Spawn New Objects
    if (g.distance - g.lastSpawnZ > 20) {
      spawnObject();
      g.lastSpawnZ = g.distance;
    }

    // Update Objects & Collision
    g.objects = g.objects.filter(obj => {
      const oldZ = obj.z;
      obj.z -= g.speed;

      // Collision Detection (Check if object crossed player Z plane)
      if (oldZ >= COLLISION_Z && obj.z < COLLISION_Z) {
        const playerY = g.isJumping ? Math.sin(g.jumpTime) * 150 : 0;
        const playerLane = g.targetLane;

        if (obj.type === 'coin') {
          // Coin collection
          if (obj.lane === playerLane && playerY < 50) {
            g.coins += 1;
            return false;
          }
        } else if (obj.type === 'ramp') {
          // Ramp interaction (auto-jump with slight boost)
          if (obj.lane === playerLane) {
            g.isJumping = true;
            g.jumpTime = Math.max(g.jumpTime, 0.4); // Start slightly into jump for height
          }
        } else if (obj.type === 'obstacle') {
          // Obstacle collision
          let hit = false;
          const type = obj.obstacleType;

          if (type === ObstacleType.LOW_HURDLE) {
            if (obj.lane === playerLane && playerY < 40) hit = true;
          } else if (type === ObstacleType.HIGH_HURDLE) {
            if (obj.lane === playerLane && !g.isDucking) hit = true;
          } else if (type === ObstacleType.SIDE_WALL_LEFT) {
            if (playerLane === Lane.LEFT) hit = true;
          } else if (type === ObstacleType.SIDE_WALL_CENTER) {
            if (playerLane === Lane.CENTER) hit = true;
          } else if (type === ObstacleType.SIDE_WALL_RIGHT) {
            if (playerLane === Lane.RIGHT) hit = true;
          } else if (type === ObstacleType.SIDE_WALL_DOUBLE_LEFT) {
            if (playerLane === Lane.LEFT || playerLane === Lane.CENTER) hit = true;
          } else if (type === ObstacleType.SIDE_WALL_DOUBLE_RIGHT) {
            if (playerLane === Lane.RIGHT || playerLane === Lane.CENTER) hit = true;
          } else if (type === ObstacleType.ENDING_HURDLE) {
            // Ending hurdle blocks all unless jumping (e.g. from the ramp)
            if (playerY < 80) hit = true;
          }

          if (hit) {
            setGameState(GameState.GAME_OVER);
          }
        }
      }

      return obj.z > -10; // Remove if passed
    });
  }, [spawnObject]);

  const draw = useCallback((ctx: CanvasRenderingContext2D) => {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const g = gameRef.current;
    
    // Clear
    ctx.fillStyle = COLORS.DARK;
    ctx.fillRect(0, 0, w, h);

    const vanishingY = h * HORIZON_Y;

    // Sky Gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, vanishingY);
    skyGrad.addColorStop(0, COLORS.SKY_TOP);
    skyGrad.addColorStop(1, COLORS.SKY_BOTTOM);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // Perspective Helper
    const project = (laneX: number, z: number, y: number = 0) => {
      const scale = 1 / (z / 100 + 0.1);
      return {
        x: w / 2 + laneX * scale,
        y: vanishingY + (h - vanishingY) * (1 / scale) * scale + (h * 0.1 * z/100) - y * scale, // Rough hack for ground projection
        transformedY: vanishingY + (1 - z / MAX_Z) * (h - vanishingY) - y * scale,
        scale
      };
    };
    
    // Better Project (Simplified for 2.5D arcade feel)
    const perspective = (laneVal: number, zVal: number, heightVal: number = 0) => {
      // zVal goes from MAX_Z (horizon) to 0 (camera)
      const normalizedZ = zVal / MAX_Z; // 1 (far) to 0 (near)
      const scale = 1.2 - normalizedZ; // 0.2 (far) to 1.2 (near)
      
      const x = w/2 + (laneVal * LANE_WIDTH) * scale;
      const groundY = vanishingY + (1 - normalizedZ) * (h - vanishingY);
      const y = groundY - heightVal * scale;
      
      return { x, y, scale };
    };

    // --- Draw Ground Grid ---
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.5;
    
    // Longitudinal lines (lanes)
    [-1.5, -0.5, 0.5, 1.5].forEach((l, i) => {
      const pTop = perspective(l, MAX_Z);
      const pBottom = perspective(l, 0);
      
      // Lane borders from theme
      ctx.strokeStyle = (i === 1 || i === 2) ? '#d946ef' : '#06b6d4';
      ctx.lineWidth = (i === 1 || i === 2) ? 3 : 2;
      
      ctx.beginPath();
      ctx.moveTo(pTop.x, pTop.y);
      ctx.lineTo(pBottom.x, pBottom.y);
      ctx.stroke();

      // Bloom
      ctx.globalAlpha = 0.15;
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.globalAlpha = 0.5;
    });

    // Lateral lines
    for (let z = 0; z <= MAX_Z; z += 10) {
      const pL = perspective(-1.5, z);
      const pR = perspective(1.5, z);
      ctx.beginPath();
      ctx.moveTo(pL.x, pL.y);
      ctx.lineTo(pR.x, pR.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1.0;

    // --- Draw Objects ---
    // Iterate backwards to draw Far objects first (Correct Z-Ordering)
    for (let i = g.objects.length - 1; i >= 0; i--) {
      const obj = g.objects[i];
      const p = perspective(obj.lane, obj.z);
      
      if (obj.type === 'coin') {
        const orbit = Math.sin(Date.now() / 200) * 5;
        ctx.fillStyle = '#facc15'; // yellow-400
        ctx.shadowBlur = 15;
        ctx.shadowColor = '#facc15';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - 40 * p.scale + orbit, 20 * p.scale, 20 * p.scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      } else if (obj.type === 'ramp') {
        ctx.fillStyle = COLORS.CYAN;
        ctx.shadowBlur = 20;
        ctx.shadowColor = COLORS.CYAN;
        
        ctx.beginPath();
        const p1 = perspective(obj.lane - 0.4, obj.z + 5);
        const p2 = perspective(obj.lane + 0.4, obj.z + 5);
        const p3 = perspective(obj.lane + 0.4, obj.z);
        const p4 = perspective(obj.lane - 0.4, obj.z);
        
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y - 30 * p3.scale); // Lift the edge
        ctx.lineTo(p4.x, p4.y - 30 * p4.scale);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1 * p.scale;
        ctx.stroke();
        ctx.shadowBlur = 0;
      } else if (obj.type === 'obstacle') {
        const type = obj.obstacleType;
        
        const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y - (type === ObstacleType.ENDING_HURDLE ? 300 : 150) * p.scale);
        grad.addColorStop(0, type === ObstacleType.ENDING_HURDLE ? '#7f1d1d' : '#f43f5e');
        grad.addColorStop(1, '#fb7185');
        ctx.fillStyle = grad;
        ctx.shadowBlur = 15;
        ctx.shadowColor = (type === ObstacleType.ENDING_HURDLE ? '#7f1d1d' : '#f43f5e');

        if (type === ObstacleType.LOW_HURDLE) {
          ctx.fillRect(p.x - 100 * p.scale, p.y - 30 * p.scale, 200 * p.scale, 30 * p.scale);
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 * p.scale;
          ctx.strokeRect(p.x - 100 * p.scale, p.y - 30 * p.scale, 200 * p.scale, 30 * p.scale);
        } else if (type === ObstacleType.HIGH_HURDLE) {
          ctx.fillRect(p.x - 100 * p.scale, p.y - 120 * p.scale, 200 * p.scale, 30 * p.scale);
          ctx.fillRect(p.x - 100 * p.scale, p.y - 120 * p.scale, 10 * p.scale, 120 * p.scale);
          ctx.fillRect(p.x + 90 * p.scale, p.y - 120 * p.scale, 10 * p.scale, 120 * p.scale);
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 * p.scale;
          ctx.strokeRect(p.x - 100 * p.scale, p.y - 120 * p.scale, 200 * p.scale, 30 * p.scale);
        } else if (type === ObstacleType.SIDE_WALL_LEFT || type === ObstacleType.SIDE_WALL_CENTER || type === ObstacleType.SIDE_WALL_RIGHT) {
          ctx.fillRect(p.x - 120 * p.scale, p.y - 150 * p.scale, 240 * p.scale, 150 * p.scale);
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 * p.scale;
          ctx.strokeRect(p.x - 120 * p.scale, p.y - 150 * p.scale, 240 * p.scale, 150 * p.scale);
        } else if (type === ObstacleType.SIDE_WALL_DOUBLE_LEFT) {
          const pL = perspective(Lane.LEFT, obj.z);
          const pC = perspective(Lane.CENTER, obj.z);
          const widthVal = (pC.x - pL.x + 240 * pC.scale);
          ctx.fillRect(pL.x - 120 * pL.scale, pL.y - 150 * pL.scale, widthVal, 150 * pL.scale);
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 * p.scale;
          ctx.strokeRect(pL.x - 120 * pL.scale, pL.y - 150 * pL.scale, widthVal, 150 * pL.scale);
        } else if (type === ObstacleType.SIDE_WALL_DOUBLE_RIGHT) {
          const pR = perspective(Lane.RIGHT, obj.z);
          const pC = perspective(Lane.CENTER, obj.z);
          const widthVal = (pR.x - pC.x + 240 * pC.scale);
          ctx.fillRect(pC.x - 120 * pC.scale, pC.y - 150 * pC.scale, widthVal, 150 * pC.scale);
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 * p.scale;
          ctx.strokeRect(pC.x - 120 * pC.scale, pC.y - 150 * pC.scale, widthVal, 150 * pC.scale);
        } else if (type === ObstacleType.ENDING_HURDLE) {
          const pLeft = perspective(-1.5, obj.z);
          const pRight = perspective(1.5, obj.z);
          ctx.fillRect(pLeft.x, pLeft.y - 300 * p.scale, pRight.x - pLeft.x, 300 * p.scale);
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 * p.scale;
          ctx.strokeRect(pLeft.x, pLeft.y - 300 * p.scale, pRight.x - pLeft.x, 300 * p.scale);
        }
        ctx.shadowBlur = 0;
      }
    }

    // --- Draw Player ---
    const playerVisualLane = g.currentX / LANE_WIDTH;
    const playerJumpHeight = g.isJumping ? Math.sin(g.jumpTime) * 150 : 0;
    const playerScale = 1.1; 
    
    // Player width and height constants
    const PLAYER_BASE_WIDTH = 40;
    const PLAYER_BASE_HEIGHT = 60;

    const playerPos = perspective(playerVisualLane, COLLISION_Z, playerJumpHeight);
    const pw = PLAYER_BASE_WIDTH * playerPos.scale * (g.isDucking ? 1.5 : 1);
    const ph = (g.isDucking ? 25 : PLAYER_BASE_HEIGHT) * playerPos.scale;
    
    ctx.save();
    ctx.translate(playerPos.x, playerPos.y);
    ctx.scale(playerScale, playerScale);
    
    ctx.shadowBlur = 20;
    ctx.shadowColor = '#06b6d4';
    ctx.fillStyle = '#22d3ee';
    
    if (g.isDucking) {
      // Sliding pose - grounded better
      ctx.beginPath();
      ctx.roundRect(-pw / 2, -ph, pw, ph, 12 * playerPos.scale);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      // Standing/Jumping pose
      ctx.beginPath();
      ctx.roundRect(-pw / 2, -ph, pw, ph, 8 * playerPos.scale);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Trail / Glow
      ctx.globalAlpha = 0.3;
      ctx.fillRect(-pw / 2, -ph, pw, ph * 1.5);
      ctx.globalAlpha = 1.0;
    }
    
    ctx.restore();
    ctx.shadowBlur = 0;
  }, []);

  const gameLoop = useCallback(() => {
    if (gameState !== GameState.PLAYING) return;
    
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    update();
    draw(ctx);
    
    requestRef.current = requestAnimationFrame(gameLoop);
  }, [gameState, update, draw]);

  // --- Effects & Event Listeners ---

  useEffect(() => {
    if (gameState === GameState.PLAYING) {
      requestRef.current = requestAnimationFrame(gameLoop);
    } else {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    }
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [gameState, gameLoop]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (gameState === GameState.START || gameState === GameState.GAME_OVER) {
        if (e.key === ' ' || e.code === 'Space') restartGame();
        return;
      }

      const g = gameRef.current;
      switch (e.key) {
        case 'ArrowLeft':
        case 'a':
        case 'A':
          if (g.targetLane > Lane.LEFT) g.targetLane -= 1;
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          if (g.targetLane < Lane.RIGHT) g.targetLane += 1;
          break;
        case 'ArrowUp':
        case 'w':
        case 'W':
          if (!g.isJumping) {
            g.isJumping = true;
            g.jumpTime = 0;
          }
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          if (!g.isDucking) {
            g.isDucking = true;
            g.duckTime = 0;
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [gameState]);

  const restartGame = () => {
    gameRef.current = {
      score: 0,
      coins: 0,
      speed: INITIAL_SPEED,
      objects: [],
      playerLane: Lane.CENTER,
      targetLane: Lane.CENTER,
      currentX: 0,
      isJumping: false,
      jumpTime: 0,
      isDucking: false,
      duckTime: 0,
      lastSpawnZ: 0,
      distance: 0,
    };
    setScore(0);
    setCoins(0);
    setGameState(GameState.PLAYING);
  };

  // High score handling
  useEffect(() => {
    if (score > highScore) {
      setHighScore(score);
      localStorage.setItem('neon_runner_highscore', score.toString());
    }
  }, [score, highScore]);

  // Handle Resize
  useEffect(() => {
    const handleResize = () => {
      if (canvasRef.current) {
        canvasRef.current.width = window.innerWidth;
        canvasRef.current.height = window.innerHeight;
        // On resize, force a redraw if possible
        const ctx = canvasRef.current.getContext('2d');
        if (ctx && gameState !== GameState.PLAYING) draw(ctx);
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, [draw, gameState]);

  return (
    <div className="relative w-full h-screen bg-black overflow-hidden font-sans select-none">
      <canvas
        ref={canvasRef}
        className="block w-full h-full"
      />

      {/* --- HUD --- */}
      {gameState === GameState.PLAYING && (
        <div className="absolute top-0 left-0 w-full p-8 flex justify-between items-start pointer-events-none z-20">
          <motion.div 
            initial={{ y: -50, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="flex flex-col"
          >
            <span className="text-xs uppercase tracking-widest text-cyan-400 font-bold mb-1">Distance</span>
            <span className="text-4xl font-black italic tracking-tighter">{score.toString().padStart(6, '0')}</span>
          </motion.div>

          <motion.div 
            initial={{ y: -50, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="flex flex-col items-end"
          >
            <span className="text-xs uppercase tracking-widest text-fuchsia-500 font-bold mb-1">Collected</span>
            <span className="text-4xl font-black italic tracking-tighter text-yellow-400">{coins}</span>
          </motion.div>
        </div>
      )}

      {/* --- UI Screens --- */}
      <AnimatePresence>
        {gameState === GameState.START && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 backdrop-blur-sm z-30"
          >
            <motion.h1 
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              className="text-8xl font-black italic tracking-tighter uppercase mb-2 text-transparent bg-clip-text bg-gradient-to-b from-cyan-400 to-blue-600 drop-shadow-[0_0_15px_rgba(34,211,238,0.5)] text-center"
            >
              NEON RUNNER
            </motion.h1>
            <p className="text-cyan-400/80 uppercase tracking-[0.3em] font-medium mb-12">Cyberpunk Endless Pursuit</p>
            
            <motion.div 
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.2 }}
              className="p-8 border border-cyan-500/30 bg-cyan-950/20 rounded-xl text-center"
            >
              <p className="text-xl mb-6 animate-pulse text-white">
                Press <span className="px-3 py-1 bg-cyan-500 text-black font-bold rounded">SPACE</span> to Initialize
              </p>
              <div className="grid grid-cols-2 gap-6 text-sm text-cyan-300/60 uppercase tracking-widest">
                <div>[A/D] Change Lanes</div>
                <div>[W] Jump</div>
                <div>[S] Slide</div>
                <div>[SPACE] Start/Restart</div>
              </div>
            </motion.div>
            
            {highScore > 0 && (
              <p className="mt-8 text-cyan-500/30 font-mono uppercase text-[10px] tracking-widest">
                System Record: {highScore.toLocaleString()}
              </p>
            )}
          </motion.div>
        )}

        {gameState === GameState.GAME_OVER && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-red-950/90 backdrop-blur-md z-30"
          >
            <motion.h2 
              initial={{ y: -20 }}
              animate={{ y: 0 }}
              className="text-7xl font-black italic tracking-tighter uppercase mb-4 text-red-500 text-center"
            >
              SYSTEM TERMINATED
            </motion.h2>
            
            <div className="text-center mb-8">
              <p className="text-slate-400 uppercase tracking-widest mb-2 text-xs">Final Distance</p>
              <p className="text-5xl font-black text-white italic tracking-tighter">{score.toLocaleString()}</p>
            </div>

            <p className="text-xl animate-bounce text-red-400">
              Press <span className="px-3 py-1 bg-red-600 text-white font-bold rounded">SPACE</span> to Reboot
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Decorative Scanlines */}
      <div className="absolute inset-0 pointer-events-none opacity-[0.03] bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] bg-[length:100%_4px,3px_100%]" />
    </div>
  );
}
