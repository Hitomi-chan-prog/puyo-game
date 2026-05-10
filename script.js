// ゲームの定数
const BOARD_WIDTH = 6;
const BOARD_HEIGHT = 12;
const CELL_SIZE = 30;
const COLORS = ['red', 'blue', 'green', 'yellow'];
const REMOVE_COUNT = 4; // 消えるのに必要なぷよの数

// ゲームの状態
let board = Array(BOARD_HEIGHT).fill().map(() => Array(BOARD_WIDTH).fill(null));

// 2個セットのぷよ（ピース）の状態
let currentPiece = createNewPiece();
let nextPiece = createNewPiece(); // 次のぷよ
let lastTime = 0;
let score = 0; // スコア
let gameOver = false; // ゲームオーバーフラグ
let isPaused = false; // ポーズフラグ
const FALL_SPEED = 500; // ミリ秒
let isFastFalling = false; // 下キー長押し時のフラグ

// 連鎖演出用の状態
let currentChain = 0; // 今の連鎖数
let isAnimatingRemoval = false; // 消去アニメーション中フラグ
let removalStartTime = 0; // 消去アニメーション開始時間
let removalCells = []; // CSSアニメーション用のセル位置
const REMOVE_ANIMATION_DURATION = 420; // 消去点滅時間

let shakeTimeout = null; // 盤面揺れ用タイマー

// === Web Audio API設定 ===
// ブラウザの自動再生制限に対応するための音声システム
let audioContext = null; // 音声処理の中核となるAudioContext
let isAudioEnabled = false; // 音が有効かどうかを示すフラグ

// AudioContextを初期化して有効にする関数
// ボタンクリックなどのユーザー操作を通じて呼び出される
function initAudio() {
    // 既にAudioContextが存在する場合
    if (audioContext) {
        // 中断状態の場合は再開（ブラウザがAudioContextを中断することがある）
        if (audioContext.state === 'suspended') {
            audioContext.resume().then(() => {
                console.log('AudioContext resumed');
                updateSoundButtonUI();
            });
        }
    } else {
        // AudioContextが存在しない場合は作成
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
            audioContext = new AudioContextClass();
            console.log('AudioContext created');
            updateSoundButtonUI();
        } else {
            console.warn('Web Audio API is not supported');
        }
    }
}

// 音が有効になったらボタンのUIを更新する関数
function updateSoundButtonUI() {
    if (audioContext && audioContext.state !== 'suspended') {
        isAudioEnabled = true;
        const soundBtn = document.getElementById('sound-btn');
        if (soundBtn) {
            soundBtn.textContent = '音ON';
            soundBtn.disabled = true; // ボタンを無効化（既に有効なので）
        }
    }
}

// 効果音を再生する関数（ぷよが消えるときに呼ばれる）
function playRemovalSound() {
    // 音が有効でない場合は何もしない
    if (!isAudioEnabled || !audioContext) {
        return;
    }
    
    try {
        console.log('sound played');
        
        // 現在の時刻を基準にして音を生成
        const now = audioContext.currentTime;
        
        // === 基本的な効果音パラメータ ===
        // 3つの周波数の音を組み合わせて、明るくて気持ちいい音を作る
        const frequencies = [
            {freq: 800, duration: 0.15},   // 低い周波数
            {freq: 1200, duration: 0.12},  // 中間周波数
            {freq: 1600, duration: 0.1}    // 高い周波数
        ];
        
        // 各周波数の音を順に生成・再生
        frequencies.forEach((f, index) => {
            // オシレーター（音波生成器）を作成
            const osc = audioContext.createOscillator();
            
            // ゲイン（音量）制御用のノードを作成
            const gain = audioContext.createGain();
            
            // 設定を適用
            osc.type = 'sine'; // 柔らかいサイン波を使用
            osc.frequency.value = f.freq; // 周波数を設定
            
            // 音量を時間経過とともに徐々に下げる（減衰）
            gain.gain.setValueAtTime(0.3, now + index * 0.05);
            gain.gain.exponentialRampToValueAtTime(0.01, now + index * 0.05 + f.duration);
            
            // ノードを接続（オシレーター → ゲイン → 出力）
            osc.connect(gain);
            gain.connect(audioContext.destination);
            
            // 音の再生を開始・停止
            osc.start(now + index * 0.05);
            osc.stop(now + index * 0.05 + f.duration);
        });
    } catch (error) {
        console.error('Error playing sound:', error);
    }
}

// Canvasの設定
const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

// 次のぷよ表示用のCanvas設定
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');

// 新しいピース（2個セットのぷよ）を生成する関数
function createNewPiece() {
    return {
        x: Math.floor(BOARD_WIDTH / 2) - 1,  // 左端の列
        y: 0,  // 一番上の行
        colors: [
            COLORS[Math.floor(Math.random() * COLORS.length)],
            COLORS[Math.floor(Math.random() * COLORS.length)]
        ],
        rotation: 0  // 0 = 縦, 1 = 横
    };
}

// ゲームループ
function gameLoop(timestamp) {
    // 最初の呼び出しで lastTime を初期化
    if (lastTime === 0) {
        lastTime = timestamp;
    }
    
    // ポーズ中はゲーム処理をスキップ
    if (!isPaused) {
        // 落下速度の計算（下キー長押しで高速落下）
        const currentFallSpeed = isFastFalling ? FALL_SPEED / 3 : FALL_SPEED;
        
        // 前回の更新から FALL_SPEED ミリ秒経ったかチェック
        if (timestamp - lastTime > currentFallSpeed) {
            update();
            lastTime = timestamp;
        }
    }
    
    draw();
    requestAnimationFrame(gameLoop);
}

// 更新処理
function update() {
    // ゲームオーバーの場合は処理を止める
    if (gameOver) {
        return;
    }

    // 消去アニメーション中であれば完了まで待機
    if (isAnimatingRemoval) {
        if (performance.now() - removalStartTime >= REMOVE_ANIMATION_DURATION) {
            finalizeRemoval();
        }
        return;
    }
    
    // ピースを下に移動
    if (canMovePiece(currentPiece.x, currentPiece.y + 1, currentPiece.rotation)) {
        currentPiece.y++;
    } else {
        // ピースを盤面に固定
        fixPieceToBoard();
        
        // 連鎖消去の処理を開始
        currentChain = 0;
        startChainRemoval();
    }
}

// 新しいぷよが盤面上部に出せるかチェック
function canSpawnPiece() {
    // ピースの初期位置でぷよが配置できるかチェック
    const spawnX = Math.floor(BOARD_WIDTH / 2) - 1;
    const spawnY = 0;
    
    // 縦向き（デフォルト）での配置をチェック
    if (spawnX < 0 || spawnX + 1 >= BOARD_WIDTH) {
        return false;
    }
    if (board[spawnY][spawnX] !== null || board[spawnY + 1][spawnX] !== null) {
        return false;
    }
    
    return true;
}

// ピースの位置と回転状態で、各ぷよの座標を計算する関数
function getPuyoPositions(piece) {
    if (piece.rotation === 0) {
        // 縦向き: 上下に並ぶ
        return [
            {x: piece.x, y: piece.y},
            {x: piece.x, y: piece.y + 1}
        ];
    } else {
        // 横向き: 左右に並ぶ
        return [
            {x: piece.x, y: piece.y},
            {x: piece.x + 1, y: piece.y}
        ];
    }
}

// ピースが移動可能かチェック（壁や他のぷよとの衝突判定）
function canMovePiece(x, y, rotation) {
    // 一時的にピースの位置を変更して、ぷよの位置をチェック
    const tempPiece = {x, y, rotation};
    const positions = getPuyoPositions(tempPiece);
    
    for (let pos of positions) {
        // 盤面外のチェック
        if (pos.x < 0 || pos.x >= BOARD_WIDTH || pos.y >= BOARD_HEIGHT) {
            return false;
        }
        // ぷよがある場所のチェック
        if (pos.y >= 0 && board[pos.y][pos.x] !== null) {
            return false;
        }
    }
    
    return true;
}

// ピースを盤面に固定する（ぷよを盤面配列に追加）
function fixPieceToBoard() {
    const positions = getPuyoPositions(currentPiece);
    
    for (let i = 0; i < positions.length; i++) {
        const pos = positions[i];
        if (pos.y >= 0 && pos.y < BOARD_HEIGHT) {
            board[pos.y][pos.x] = currentPiece.colors[i];
        }
    }
}

// 連鎖処理の開始
function startChainRemoval() {
    // すでに消去演出中であれば何もしない
    if (isAnimatingRemoval) {
        return;
    }
    
    const toRemove = findRemovableCells();
    if (toRemove.size === 0) {
        // 連鎖が存在しなければ次のピースを出す
        spawnNextPiece();
        return;
    }
    
    currentChain++;
    const points = toRemove.size * 10;
    score += points;
    document.getElementById('score').textContent = score;
    showScorePopup(points);
    showChainMessage(currentChain);
    if (currentChain >= 2) {
        startShake();
    }
    // ぷよが消えるタイミングで効果音を再生
    playRemovalSound();
    startRemovalAnimation(toRemove);
}

// 盤面から消すべきセルを見つける
function findRemovableCells() {
    let toRemove = new Set();
    
    // すべてのぷよをチェック（縦・横で4つ以上つながったもの）
    for (let y = 0; y < BOARD_HEIGHT; y++) {
        for (let x = 0; x < BOARD_WIDTH; x++) {
            if (board[y][x]) {
                let horizontalCount = getConnectedCount(x, y, 1, 0);
                if (horizontalCount >= REMOVE_COUNT) {
                    for (let i = 0; i < horizontalCount; i++) {
                        toRemove.add((y * BOARD_WIDTH) + (x + i));
                    }
                }
                let verticalCount = getConnectedCount(x, y, 0, 1);
                if (verticalCount >= REMOVE_COUNT) {
                    for (let i = 0; i < verticalCount; i++) {
                        toRemove.add(((y + i) * BOARD_WIDTH) + x);
                    }
                }
            }
        }
    }
    
    // 2×2の同じ色ぷよをチェック
    for (let y = 0; y < BOARD_HEIGHT - 1; y++) {
        for (let x = 0; x < BOARD_WIDTH - 1; x++) {
            if (board[y][x] &&
                board[y][x] === board[y][x + 1] &&
                board[y][x] === board[y + 1][x] &&
                board[y][x] === board[y + 1][x + 1]) {
                toRemove.add((y * BOARD_WIDTH) + x);
                toRemove.add((y * BOARD_WIDTH) + (x + 1));
                toRemove.add(((y + 1) * BOARD_WIDTH) + x);
                toRemove.add(((y + 1) * BOARD_WIDTH) + (x + 1));
            }
        }
    }
    return toRemove;
}

// 消えるセルの演出を開始する
function startRemovalAnimation(toRemove) {
    isAnimatingRemoval = true;
    removalStartTime = performance.now();
    removalCells = Array.from(toRemove).map((index) => {
        const y = Math.floor(index / BOARD_WIDTH);
        const x = index % BOARD_WIDTH;
        return {x, y, color: board[y][x]};
    });
    createRemovalEffects(removalCells);
}

// アニメーションが終了したらセルを削除して重力適用
function finalizeRemoval() {
    // まずセルを消す
    for (const cell of removalCells) {
        board[cell.y][cell.x] = null;
    }
    removalCells = [];
    isAnimatingRemoval = false;
    removeRemovalEffects();
    
    // ぷよを下に落とす
    applyGravity();
    
    // さらに連鎖が発生するか確認
    const nextRemove = findRemovableCells();
    if (nextRemove.size > 0) {
        currentChain++;
        const points = nextRemove.size * 10;
        score += points;
        document.getElementById('score').textContent = score;
        showScorePopup(points);
        showChainMessage(currentChain);
        if (currentChain >= 2) {
            startShake();
        }
        // 連鎖中もぷよが消えるたびに効果音を再生
        playRemovalSound();
        startRemovalAnimation(nextRemove);
    } else {
        // 連鎖終了後に次のピースを出す
        spawnNextPiece();
    }
}

let chainMessageTimeout = null;
let scorePopupTimeout = null;

function createRemovalEffects(cells) {
    const effectsContainer = document.getElementById('cell-effects');
    effectsContainer.innerHTML = '';
    for (const cell of cells) {
        const effect = document.createElement('div');
        effect.className = 'cell-effect';
        effect.style.left = `${cell.x * CELL_SIZE}px`;
        effect.style.top = `${cell.y * CELL_SIZE}px`;
        effect.style.backgroundColor = cell.color;
        effectsContainer.appendChild(effect);
    }
}

function removeRemovalEffects() {
    const effectsContainer = document.getElementById('cell-effects');
    effectsContainer.innerHTML = '';
}

function showChainMessage(chain) {
    const chainMessage = document.getElementById('chain-message');
    chainMessage.textContent = `${chain}連鎖！`;
    chainMessage.classList.remove('show');
    void chainMessage.offsetWidth;
    chainMessage.classList.add('show');
    if (chainMessageTimeout) {
        clearTimeout(chainMessageTimeout);
    }
    chainMessageTimeout = setTimeout(() => {
        chainMessage.classList.remove('show');
    }, 900);
}

function showScorePopup(points) {
    const scorePopup = document.getElementById('score-popup');
    scorePopup.textContent = `+${points}`;
    scorePopup.classList.remove('show');
    void scorePopup.offsetWidth;
    scorePopup.classList.add('show');
    if (scorePopupTimeout) {
        clearTimeout(scorePopupTimeout);
    }
    scorePopupTimeout = setTimeout(() => {
        scorePopup.classList.remove('show');
    }, 800);
}

function startShake() {
    const gameArea = document.querySelector('.game-area');
    if (!gameArea) return;
    gameArea.classList.add('shake');
    if (shakeTimeout) {
        clearTimeout(shakeTimeout);
    }
    shakeTimeout = setTimeout(() => {
        gameArea.classList.remove('shake');
    }, 300);
}

// 次のピースを出す処理
function spawnNextPiece() {
    if (canSpawnPiece()) {
        currentPiece = nextPiece;
        nextPiece = createNewPiece();
    } else {
        gameOver = true;
    }
}

// 指定方向に同じ色のぷよがいくつつながっているかカウント
function getConnectedCount(x, y, dx, dy) {
    const color = board[y][x];
    let count = 1;
    let nx = x + dx;
    let ny = y + dy;
    
    // 指定方向に同じ色のぷよを数える
    while (nx >= 0 && nx < BOARD_WIDTH && ny >= 0 && ny < BOARD_HEIGHT && board[ny][nx] === color) {
        count++;
        nx += dx;
        ny += dy;
    }
    
    return count;
}

// 消す対象のぷよを実際に消す
function removeConnectedPuyos(toRemove) {
    // セットからぷよを消す
    for (let index of toRemove) {
        let y = Math.floor(index / BOARD_WIDTH);
        let x = index % BOARD_WIDTH;
        board[y][x] = null;
    }
}

// 重力を適用（上のぷよを下に落とす）
function applyGravity() {
    // 下から上へ処理（下から積む）
    for (let x = 0; x < BOARD_WIDTH; x++) {
        let emptyY = -1;
        
        // 下から上へスキャン
        for (let y = BOARD_HEIGHT - 1; y >= 0; y--) {
            if (board[y][x] === null) {
                // 空いているセルを記録
                if (emptyY === -1) {
                    emptyY = y;
                }
            } else if (emptyY !== -1) {
                // ぷよがあり、上に空いているセルがある場合
                board[emptyY][x] = board[y][x];
                board[y][x] = null;
                emptyY--; // 次の空きセル候補
            }
        }
    }
}

// 描画処理
function draw() {
    // 背景をクリア
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // スコアを表示
    document.getElementById('score').textContent = score;

    // 盤面の空マスを描画（白背景と薄い枠線）
    ctx.strokeStyle = '#ddd';
    ctx.lineWidth = 1;
    for (let y = 0; y < BOARD_HEIGHT; y++) {
        for (let x = 0; x < BOARD_WIDTH; x++) {
            ctx.fillStyle = '#fff';
            ctx.fillRect(x * CELL_SIZE, y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
            ctx.strokeRect(x * CELL_SIZE, y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
        }
    }

    // 盤面を描画（固定されたぷよ）
    for (let y = 0; y < BOARD_HEIGHT; y++) {
        for (let x = 0; x < BOARD_WIDTH; x++) {
            if (board[y][x]) {
                drawPuyo(x, y, board[y][x]);
            }
        }
    }

    // ゲームオーバーでない場合、現在のピース（落下中のぷよ2個）を描画
    if (!gameOver) {
        const positions = getPuyoPositions(currentPiece);
        for (let i = 0; i < positions.length; i++) {
            const pos = positions[i];
            drawPuyo(pos.x, pos.y, currentPiece.colors[i]);
        }
    }

    // 次のぷよを描画
    drawNextPiece();

    // ゲームオーバー画面を描画
    if (gameOver) {
        drawGameOverScreen();
    }
}

// ゲームオーバー画面を描画する関数
function drawGameOverScreen() {
    // 半透明の黒い背景を描画
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // 「GAME」テキストを描画
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 28px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('GAME', canvas.width / 2, canvas.height / 2 - 35);
    
    // 「OVER」テキストを描画
    ctx.fillText('OVER', canvas.width / 2, canvas.height / 2 - 5);
    
    // スコアテキストを描画
    ctx.font = 'bold 18px Arial';
    ctx.fillText('SCORE: ' + score, canvas.width / 2, canvas.height / 2 + 25);
    
    // リスタートボタンを表示する
    document.getElementById('restart-btn').style.display = 'block';
}

// ぷよを描画する関数（キャンバスに円を描画）
function drawPuyo(x, y, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x * CELL_SIZE + CELL_SIZE / 2, y * CELL_SIZE + CELL_SIZE / 2, CELL_SIZE / 2 - 2, 0, Math.PI * 2);
    ctx.fill();
}

// 次のぷよを描画する関数
function drawNextPiece() {
    // 次のぷよ用Canvasをクリア
    nextCtx.fillStyle = '#fff';
    nextCtx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);
    
    // 次のぷよの位置を計算（中央に配置）
    const nextPositions = getPuyoPositions(nextPiece);
    
    // 次のぷよを描画（小さいサイズで）
    const smallCellSize = 20; // 小さいぷよのサイズ
    for (let i = 0; i < nextPositions.length; i++) {
        const pos = nextPositions[i];
        // 次のぷよの相対位置を計算して中央に配置
        const drawX = (nextCanvas.width / 2) + (pos.x - nextPiece.x) * smallCellSize;
        const drawY = (nextCanvas.height / 2) + (pos.y - nextPiece.y) * smallCellSize;
        
        nextCtx.fillStyle = nextPiece.colors[i];
        nextCtx.beginPath();
        nextCtx.arc(drawX, drawY, smallCellSize / 2 - 2, 0, Math.PI * 2);
        nextCtx.fill();
    }
}

// キーボード入力処理
document.addEventListener('keydown', (event) => {
    // 最初のキー操作で音を有効化（ブラウザの自動再生制限対応）
    if (!isAudioEnabled && !audioContext) {
        initAudio();
    }
    
    // ゲームオーバー時またはアニメーション中はキー入力を無効にする
    if (gameOver || isAnimatingRemoval) {
        return;
    }
    
    // Pキーでポーズ切り替え
    if (event.key === 'p' || event.key === 'P') {
        togglePause();
        return;
    }
    
    // ポーズ中は移動・回転操作を無効にする
    if (isPaused) {
        return;
    }
    
    // 左移動
    if (event.key === 'ArrowLeft') {
        if (canMovePiece(currentPiece.x - 1, currentPiece.y, currentPiece.rotation)) {
            currentPiece.x--;
        }
    } 
    // 右移動
    else if (event.key === 'ArrowRight') {
        if (canMovePiece(currentPiece.x + 1, currentPiece.y, currentPiece.rotation)) {
            currentPiece.x++;
        }
    } 
    // 回転（上キーで90度回転）
    else if (event.key === 'ArrowUp') {
        const newRotation = (currentPiece.rotation + 1) % 2;
        if (canMovePiece(currentPiece.x, currentPiece.y, newRotation)) {
            currentPiece.rotation = newRotation;
        }
    }
    // 高速落下（下キーを押している間は早く落ちる）
    else if (event.key === 'ArrowDown') {
        isFastFalling = true;
    }
});

// キーが離されたときの処理
document.addEventListener('keyup', (event) => {
    if (isAnimatingRemoval) {
        return;
    }
    if (event.key === 'ArrowDown') {
        isFastFalling = false;
    }
});

// ゲームをリスタート（初期化）する関数
function restartGame() {
    // 盤面をリセット
    board = Array(BOARD_HEIGHT).fill().map(() => Array(BOARD_WIDTH).fill(null));
    
    // スコアをリセット
    score = 0;
    
    // 新しいピースを生成
    currentPiece = createNewPiece();
    nextPiece = createNewPiece();
    
    // ゲームオーバーフラグをリセット
    gameOver = false;
    
    // ポーズ状態をリセット
    isPaused = false;
    const pauseBtn = document.getElementById('pause-btn');
    pauseBtn.textContent = 'ポーズ';
    pauseBtn.style.backgroundColor = '#ff9800';
    
    // スコア表示を更新
    document.getElementById('score').textContent = score;
    
    // リスタートボタンを非表示にする
    document.getElementById('restart-btn').style.display = 'none';

    // 連鎖演出状態をリセット
    currentChain = 0;
    isAnimatingRemoval = false;
    removalCells = [];
    removalStartTime = 0;
    removeRemovalEffects();
    const chainMessage = document.getElementById('chain-message');
    const scorePopup = document.getElementById('score-popup');
    if (chainMessage) {
        chainMessage.classList.remove('show');
        chainMessage.textContent = '';
    }
    if (scorePopup) {
        scorePopup.classList.remove('show');
        scorePopup.textContent = '';
    }
    if (chainMessageTimeout) {
        clearTimeout(chainMessageTimeout);
        chainMessageTimeout = null;
    }
    if (scorePopupTimeout) {
        clearTimeout(scorePopupTimeout);
        scorePopupTimeout = null;
    }
    if (shakeTimeout) {
        clearTimeout(shakeTimeout);
        shakeTimeout = null;
    }
}

// ポーズ機能を切り替える関数
function togglePause() {
    // ゲームオーバー中はポーズできない
    if (gameOver) {
        return;
    }
    
    isPaused = !isPaused;
    
    // ポーズボタンの表示を更新
    const pauseBtn = document.getElementById('pause-btn');
    if (isPaused) {
        pauseBtn.textContent = '再開';
        pauseBtn.style.backgroundColor = '#2196F3'; // 青色に変更
    } else {
        pauseBtn.textContent = 'ポーズ';
        pauseBtn.style.backgroundColor = '#ff9800'; // オレンジ色に戻す
    }
}

// ゲームを開始する呼び出し
requestAnimationFrame(gameLoop);