/**
 * Leonid Paint - Windows 95 MS Paint Style
 * A collaborative pixel canvas for saying goodbye to Leonid
 */

// ============ CONFIG ============
const CONFIG = {
    CANVAS_WIDTH: 512,
    CANVAS_HEIGHT: 512,
    PIXEL_SIZE: 1,
    DEFAULT_ZOOM: 1,
    MIN_ZOOM: 0.25,
    MAX_ZOOM: 16,
    ZOOM_STEP: 1.25,        // For button clicks
    ZOOM_SENSITIVITY: 0.005  // For trackpad/wheel
};

// Classic Windows Paint color palette
const PALETTE = [
    '#000000', '#808080', '#800000', '#808000', '#008000', '#008080', '#000080', '#800080',
    '#808040', '#004040', '#0080ff', '#004080', '#8000ff', '#804000', '#ffffff', '#c0c0c0',
    '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ffff80', '#00ff80',
    '#80ffff', '#8080ff', '#ff0080', '#ff8040'
];

// ============ STATE ============
const state = {
    canvas: null,
    ctx: null,
    socket: null,
    pixels: new Map(),
    sessionId: null,
    currentColor: '#000000',
    currentTool: 'pencil',
    zoom: CONFIG.DEFAULT_ZOOM,
    isDrawing: false,
    isPanning: false,
    lastPos: null,
    panStart: null,
    scrollStart: null,
    history: [],        // Stack of strokes for undo
    currentStroke: [],  // Current stroke being drawn (pixels in one mouse drag)
    // Touch gesture state for two-finger gestures
    touch: {
        active: false,
        startDist: 0,
        startZoom: 1,
        startCenter: null,
        startScroll: null,
        // Delay before drawing starts (to detect two-finger gesture)
        drawDelay: null,
        pendingTouch: null
    }
};

// ============ INITIALIZATION ============
document.addEventListener('DOMContentLoaded', init);

function init() {
    state.canvas = document.getElementById('pixel-canvas');
    state.ctx = state.canvas.getContext('2d');

    state.canvas.width = CONFIG.CANVAS_WIDTH;
    state.canvas.height = CONFIG.CANVAS_HEIGHT;

    initPalette();
    initTools();
    initCanvasEvents();
    initSocket();
    initModal();
    initMenu();

    updateZoomDisplay();
    render();
}

// ============ PALETTE ============
function initPalette() {
    const paletteEl = document.getElementById('color-palette');

    PALETTE.forEach((color, index) => {
        const swatch = document.createElement('div');
        swatch.className = 'color-swatch';
        swatch.style.backgroundColor = color;
        swatch.dataset.color = color;

        if (index === 0) swatch.classList.add('selected');

        swatch.addEventListener('click', () => selectColor(color));
        paletteEl.appendChild(swatch);
    });
}

function selectColor(color) {
    state.currentColor = color;
    document.getElementById('fg-color').style.backgroundColor = color;

    document.querySelectorAll('.color-swatch').forEach(s => {
        s.classList.toggle('selected', s.dataset.color === color);
    });

    // Switch to pencil when selecting a color
    if (state.currentTool === 'eraser') {
        selectTool('pencil');
    }
}

// ============ TOOLS ============
function initTools() {
    const tools = ['pencil', 'eraser', 'move', 'zoom-in', 'zoom-out'];

    tools.forEach(tool => {
        const btn = document.getElementById(`tool-${tool}`);
        if (btn) {
            btn.addEventListener('click', () => selectTool(tool));
        }
    });

    // Clear my pixels button
    const clearBtn = document.getElementById('tool-clear-mine');
    if (clearBtn) {
        clearBtn.addEventListener('click', clearMyPixels);
    }

    // Undo button
    const undoBtn = document.getElementById('tool-undo');
    if (undoBtn) {
        undoBtn.addEventListener('click', undoLastAction);
    }

    selectTool('pencil');
}

function selectTool(tool) {
    // Handle zoom tools immediately
    if (tool === 'zoom-in') {
        zoomIn();
        return;
    }
    if (tool === 'zoom-out') {
        zoomOut();
        return;
    }

    state.currentTool = tool;

    document.querySelectorAll('.tool-btn').forEach(btn => {
        btn.classList.remove('active');
    });

    const btn = document.getElementById(`tool-${tool}`);
    if (btn) btn.classList.add('active');

    // Update cursor
    if (tool === 'move') {
        state.canvas.classList.add('move-mode');
    } else {
        state.canvas.classList.remove('move-mode');
    }

    updateStatus();
}

// ============ CANVAS EVENTS ============
function initCanvasEvents() {
    const canvas = state.canvas;
    const scrollContainer = document.getElementById('canvas-scroll');

    // Mouse events
    canvas.addEventListener('mousedown', onPointerDown);
    canvas.addEventListener('mousemove', onPointerMove);
    canvas.addEventListener('mouseup', onPointerUp);
    canvas.addEventListener('mouseleave', onPointerUp);

    // Touch events
    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd);

    // Wheel zoom
    scrollContainer.addEventListener('wheel', onWheel, { passive: false });

    // Prevent macOS Safari/Chrome gesture events (pinch zoom)
    scrollContainer.addEventListener('gesturestart', onGesture, { passive: false });
    scrollContainer.addEventListener('gesturechange', onGesture, { passive: false });
    scrollContainer.addEventListener('gestureend', onGesture, { passive: false });

    // Prevent context menu
    canvas.addEventListener('contextmenu', e => e.preventDefault());
}

function onPointerDown(e) {
    const pos = getPixelPos(e);
    state.lastPos = pos;

    if (state.currentTool === 'move') {
        state.isPanning = true;
        state.panStart = { x: e.clientX, y: e.clientY };
        const scroll = document.getElementById('canvas-scroll');
        state.scrollStart = { x: scroll.scrollLeft, y: scroll.scrollTop };
    } else {
        state.isDrawing = true;
        handleDraw(pos);
    }
}

function onPointerMove(e) {
    const pos = getPixelPos(e);
    updateCoordinates(pos);

    if (state.isPanning && state.panStart) {
        const dx = e.clientX - state.panStart.x;
        const dy = e.clientY - state.panStart.y;
        const scroll = document.getElementById('canvas-scroll');
        scroll.scrollLeft = state.scrollStart.x - dx;
        scroll.scrollTop = state.scrollStart.y - dy;
    } else if (state.isDrawing) {
        // Draw line from last position
        if (state.lastPos) {
            drawLine(state.lastPos.x, state.lastPos.y, pos.x, pos.y);
        }
        state.lastPos = pos;
    }
}

function onPointerUp(e) {
    // Save stroke to history if we were drawing
    if (state.isDrawing && state.currentStroke.length > 0) {
        state.history.push([...state.currentStroke]);
        console.log('Stroke saved:', state.currentStroke.length, 'pixels. Total strokes:', state.history.length);
        state.currentStroke = [];
    }

    state.isDrawing = false;
    state.isPanning = false;
    state.lastPos = null;
    state.panStart = null;
}

function onTouchStart(e) {
    e.preventDefault();

    if (e.touches.length === 1 && !state.touch.active) {
        // Single finger - wait a bit before drawing (to detect two-finger gesture)
        const touch = e.touches[0];
        state.touch.pendingTouch = {
            clientX: touch.clientX,
            clientY: touch.clientY
        };

        // Clear any existing delay
        if (state.touch.drawDelay) {
            clearTimeout(state.touch.drawDelay);
        }

        // Start drawing after short delay (if second finger doesn't appear)
        state.touch.drawDelay = setTimeout(() => {
            if (state.touch.pendingTouch && !state.touch.active) {
                onPointerDown({
                    clientX: state.touch.pendingTouch.clientX,
                    clientY: state.touch.pendingTouch.clientY,
                    target: state.canvas
                });
                state.touch.pendingTouch = null;
            }
        }, 80); // 80ms delay to detect two-finger gesture

    } else if (e.touches.length === 2) {
        // Two fingers - cancel pending draw and start pinch zoom / pan
        if (state.touch.drawDelay) {
            clearTimeout(state.touch.drawDelay);
            state.touch.drawDelay = null;
        }
        state.touch.pendingTouch = null;
        state.isDrawing = false;
        state.touch.active = true;

        const touch1 = e.touches[0];
        const touch2 = e.touches[1];

        // Calculate initial distance between fingers
        state.touch.startDist = getTouchDistance(touch1, touch2);
        state.touch.startZoom = state.zoom;

        // Calculate center point between fingers
        state.touch.startCenter = getTouchCenter(touch1, touch2);

        // Save scroll position
        const scroll = document.getElementById('canvas-scroll');
        state.touch.startScroll = { x: scroll.scrollLeft, y: scroll.scrollTop };
    }
}

function onTouchMove(e) {
    e.preventDefault();

    if (e.touches.length === 1 && !state.touch.active) {
        const touch = e.touches[0];

        // If we're already drawing, continue
        if (state.isDrawing) {
            onPointerMove({
                clientX: touch.clientX,
                clientY: touch.clientY,
                target: state.canvas
            });
        } else if (state.touch.pendingTouch) {
            // Update pending touch position (for delayed draw start)
            state.touch.pendingTouch = {
                clientX: touch.clientX,
                clientY: touch.clientY
            };
        }
    } else if (e.touches.length === 2 && state.touch.active) {
        // Two fingers - pinch zoom and pan
        const touch1 = e.touches[0];
        const touch2 = e.touches[1];

        // Calculate new distance for zoom
        const currentDist = getTouchDistance(touch1, touch2);
        const scale = currentDist / state.touch.startDist;
        const newZoom = state.touch.startZoom * scale;
        state.zoom = Math.max(CONFIG.MIN_ZOOM, Math.min(CONFIG.MAX_ZOOM, newZoom));
        applyZoom();

        // Calculate pan (movement of center point)
        const currentCenter = getTouchCenter(touch1, touch2);
        const dx = currentCenter.x - state.touch.startCenter.x;
        const dy = currentCenter.y - state.touch.startCenter.y;

        const scroll = document.getElementById('canvas-scroll');
        scroll.scrollLeft = state.touch.startScroll.x - dx;
        scroll.scrollTop = state.touch.startScroll.y - dy;
    }
}

function onTouchEnd(e) {
    // Clear pending draw delay
    if (state.touch.drawDelay) {
        clearTimeout(state.touch.drawDelay);
        state.touch.drawDelay = null;
    }
    state.touch.pendingTouch = null;

    if (e.touches.length === 0) {
        // All fingers lifted
        state.touch.active = false;
        onPointerUp(e);
    } else if (e.touches.length === 1 && state.touch.active) {
        // Went from 2 fingers to 1 - stop gesture, don't start drawing
        state.touch.active = false;
    }
}

// Helper: Calculate distance between two touch points
function getTouchDistance(touch1, touch2) {
    const dx = touch2.clientX - touch1.clientX;
    const dy = touch2.clientY - touch1.clientY;
    return Math.sqrt(dx * dx + dy * dy);
}

// Helper: Calculate center point between two touches
function getTouchCenter(touch1, touch2) {
    return {
        x: (touch1.clientX + touch2.clientX) / 2,
        y: (touch1.clientY + touch2.clientY) / 2
    };
}

function onWheel(e) {
    // Trackpad pinch-zoom sends ctrlKey with wheel events
    // Regular wheel scroll without ctrl should just scroll
    if (e.ctrlKey || e.metaKey) {
        e.preventDefault();

        // Smooth zoom based on delta
        const delta = -e.deltaY * CONFIG.ZOOM_SENSITIVITY;
        const newZoom = state.zoom * (1 + delta);

        // Clamp to min/max
        state.zoom = Math.max(CONFIG.MIN_ZOOM, Math.min(CONFIG.MAX_ZOOM, newZoom));
        applyZoom();
    }
}

// Handle macOS Safari gesture events (pinch on trackpad)
let gestureStartZoom = 1;
function onGesture(e) {
    e.preventDefault();

    if (e.type === 'gesturestart') {
        gestureStartZoom = state.zoom;
    } else if (e.type === 'gesturechange') {
        const newZoom = gestureStartZoom * e.scale;
        state.zoom = Math.max(CONFIG.MIN_ZOOM, Math.min(CONFIG.MAX_ZOOM, newZoom));
        applyZoom();
    }
}

function getPixelPos(e) {
    const rect = state.canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - rect.left) / state.zoom);
    const y = Math.floor((e.clientY - rect.top) / state.zoom);
    return { x, y };
}

// ============ DRAWING ============
function handleDraw(pos) {
    if (pos.x < 0 || pos.x >= CONFIG.CANVAS_WIDTH ||
        pos.y < 0 || pos.y >= CONFIG.CANVAS_HEIGHT) {
        return;
    }

    if (state.currentTool === 'pencil') {
        placePixel(pos.x, pos.y, state.currentColor);
    } else if (state.currentTool === 'eraser') {
        erasePixel(pos.x, pos.y);
    }
}

function drawLine(x0, y0, x1, y1) {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
        handleDraw({ x: x0, y: y0 });

        if (x0 === x1 && y0 === y1) break;

        const e2 = 2 * err;
        if (e2 > -dy) {
            err -= dy;
            x0 += sx;
        }
        if (e2 < dx) {
            err += dx;
            y0 += sy;
        }
    }
}

function placePixel(x, y, color, skipHistory = false) {
    const key = `${x},${y}`;
    const existing = state.pixels.get(key);

    if (existing && existing.is_protected) {
        return; // Can't draw on protected pixels
    }

    // Track in current stroke for undo (only if not from undo operation)
    if (!skipHistory) {
        // Check if we already modified this pixel in current stroke
        const alreadyInStroke = state.currentStroke.find(p => p.x === x && p.y === y);
        if (!alreadyInStroke) {
            state.currentStroke.push({
                type: 'place',
                x: x,
                y: y,
                prevColor: existing ? existing.color : null
            });
        }
    }

    // Optimistic update
    state.pixels.set(key, {
        color: color,
        is_mine: true,
        is_protected: false
    });
    renderPixel(x, y);

    // Send to server
    if (state.socket) {
        state.socket.emit('pixel:place', { x, y, color });
    }
}

function erasePixel(x, y, skipHistory = false) {
    const key = `${x},${y}`;
    const existing = state.pixels.get(key);

    if (!existing) return;
    if (existing.is_protected) return;
    if (!existing.is_mine) {
        // Silent fail during undo if someone else took the pixel
        if (!skipHistory) {
            setStatus("Can't erase - not your pixel!");
        }
        return;
    }

    // Track in current stroke for undo (only if not from undo operation)
    if (!skipHistory) {
        const alreadyInStroke = state.currentStroke.find(p => p.x === x && p.y === y);
        if (!alreadyInStroke) {
            state.currentStroke.push({
                type: 'erase',
                x: x,
                y: y,
                prevColor: existing.color
            });
        }
    }

    // Optimistic update
    state.pixels.delete(key);
    renderPixel(x, y);

    // Send to server
    if (state.socket) {
        state.socket.emit('pixel:erase', { x, y });
    }
}

function clearMyPixels() {
    if (!confirm('Delete ALL your pixels? This cannot be undone!')) {
        return;
    }

    // Clear history since we're deleting everything
    state.history = [];

    // Send to server
    if (state.socket) {
        state.socket.emit('pixels:clear-mine', {}, (response) => {
            if (response && response.success) {
                setStatus(`Cleared ${response.count} of your pixels`);
            } else {
                setStatus('Failed to clear pixels');
            }
        });
    }
}

function undoLastAction() {
    console.log('Undo called, strokes in history:', state.history.length);

    if (state.history.length === 0) {
        setStatus('Nothing to undo');
        return;
    }

    const stroke = state.history.pop();
    console.log('Undoing stroke with', stroke.length, 'pixels');

    // Undo all pixels in the stroke (in reverse order)
    for (let i = stroke.length - 1; i >= 0; i--) {
        const action = stroke[i];

        if (action.type === 'place') {
            if (action.prevColor) {
                // Restore previous color
                placePixel(action.x, action.y, action.prevColor, true);
            } else {
                // Delete pixel (was empty before)
                const key = `${action.x},${action.y}`;
                const existing = state.pixels.get(key);
                if (existing && !existing.is_protected) {
                    state.pixels.delete(key);
                    renderPixel(action.x, action.y);
                    if (state.socket) {
                        state.socket.emit('pixel:erase', { x: action.x, y: action.y });
                    }
                }
            }
        } else if (action.type === 'erase') {
            // Restore erased pixel
            placePixel(action.x, action.y, action.prevColor, true);
        }
    }

    setStatus(`Undo stroke (${state.history.length} left)`);
}

// ============ RENDERING ============
function render() {
    const ctx = state.ctx;

    // Clear to white
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT);

    // Draw all pixels
    for (const [key, pixel] of state.pixels) {
        const [x, y] = key.split(',').map(Number);
        ctx.fillStyle = pixel.color;
        ctx.fillRect(x, y, 1, 1);
    }
}

function renderPixel(x, y) {
    const key = `${x},${y}`;
    const pixel = state.pixels.get(key);

    if (pixel) {
        state.ctx.fillStyle = pixel.color;
        state.ctx.fillRect(x, y, 1, 1);
    } else {
        state.ctx.fillStyle = '#ffffff';
        state.ctx.fillRect(x, y, 1, 1);
    }
}

// ============ ZOOM ============
function zoomIn() {
    if (state.zoom < CONFIG.MAX_ZOOM) {
        state.zoom *= CONFIG.ZOOM_STEP;
        applyZoom();
    }
}

function zoomOut() {
    if (state.zoom > CONFIG.MIN_ZOOM) {
        state.zoom /= CONFIG.ZOOM_STEP;
        applyZoom();
    }
}

function applyZoom() {
    state.canvas.style.width = `${CONFIG.CANVAS_WIDTH * state.zoom}px`;
    state.canvas.style.height = `${CONFIG.CANVAS_HEIGHT * state.zoom}px`;
    updateZoomDisplay();
}

function updateZoomDisplay() {
    document.getElementById('zoom-level').textContent = `${Math.round(state.zoom * 100)}%`;
}

function centerCanvasOnMobile() {
    // Small delay to ensure DOM is ready
    setTimeout(() => {
        const scroll = document.getElementById('canvas-scroll');

        // Center the scroll position
        const scrollWidth = scroll.scrollWidth;
        const scrollHeight = scroll.scrollHeight;
        const clientWidth = scroll.clientWidth;
        const clientHeight = scroll.clientHeight;

        // Scroll to center (where LEONID text is)
        scroll.scrollLeft = (scrollWidth - clientWidth) / 2;
        scroll.scrollTop = (scrollHeight - clientHeight) / 2;
    }, 100);
}

// ============ SOCKET ============
function initSocket() {
    state.socket = io({
        transports: ['websocket', 'polling']
    });

    state.socket.on('connect', () => {
        setStatus('Connected to server');
        loadCanvas();
    });

    state.socket.on('disconnect', () => {
        setStatus('Disconnected from server');
    });

    state.socket.on('canvas:update', handleCanvasUpdate);

    state.socket.on('user:count', count => {
        document.getElementById('online-count').textContent = `Online: ${count}`;
    });
}

function loadCanvas() {
    fetch('/api/canvas')
        .then(res => res.json())
        .then(data => {
            state.sessionId = data.session_id;
            state.pixels.clear();

            for (const px of data.pixels) {
                state.pixels.set(`${px.x},${px.y}`, {
                    color: px.color,
                    is_mine: px.is_mine,
                    is_protected: px.is_protected
                });
            }

            render();
            centerCanvasOnMobile();
            setStatus('Canvas loaded! Draw something nice for Leonid!');
        })
        .catch(err => {
            setStatus('Error loading canvas');
            console.error(err);
        });
}

function handleCanvasUpdate(data) {
    if (data.action === 'place') {
        state.pixels.set(`${data.x},${data.y}`, {
            color: data.color,
            is_mine: data.owner_session === state.sessionId,
            is_protected: false
        });
        renderPixel(data.x, data.y);
    } else if (data.action === 'erase') {
        state.pixels.delete(`${data.x},${data.y}`);
        renderPixel(data.x, data.y);
    }
}

// ============ MODAL ============
function initModal() {
    document.getElementById('modal-close').addEventListener('click', closeModal);
    document.getElementById('modal-ok').addEventListener('click', closeModal);

    state.canvas.addEventListener('dblclick', (e) => {
        if (state.currentTool === 'move') {
            const pos = getPixelPos(e);
            showPixelInfo(pos.x, pos.y);
        }
    });
}

function showPixelInfo(x, y) {
    const key = `${x},${y}`;
    const pixel = state.pixels.get(key);
    const modal = document.getElementById('pixel-modal');
    const deleteBtn = document.getElementById('modal-delete');

    document.getElementById('modal-coords').textContent = `Position: (${x}, ${y})`;

    if (!pixel) {
        document.getElementById('modal-owner').textContent = 'Status: Empty';
        deleteBtn.classList.add('hidden');
    } else if (pixel.is_protected) {
        document.getElementById('modal-owner').textContent = 'Status: Protected (LEONID)';
        deleteBtn.classList.add('hidden');
    } else if (pixel.is_mine) {
        document.getElementById('modal-owner').textContent = 'Status: Your pixel';
        deleteBtn.classList.remove('hidden');
        deleteBtn.onclick = () => {
            erasePixel(x, y);
            closeModal();
        };
    } else {
        document.getElementById('modal-owner').textContent = "Status: Someone else's pixel";
        deleteBtn.classList.add('hidden');
    }

    modal.classList.remove('hidden');
}

function closeModal() {
    document.getElementById('pixel-modal').classList.add('hidden');
}

// ============ MENU ============
function initMenu() {
    document.getElementById('menu-export').addEventListener('click', exportPNG);
}

function exportPNG() {
    // Create scaled canvas for export
    const scale = 4;
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = CONFIG.CANVAS_WIDTH * scale;
    exportCanvas.height = CONFIG.CANVAS_HEIGHT * scale;
    const ctx = exportCanvas.getContext('2d');

    ctx.imageSmoothingEnabled = false;

    // Fill white background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

    // Draw pixels scaled
    for (const [key, pixel] of state.pixels) {
        const [x, y] = key.split(',').map(Number);
        ctx.fillStyle = pixel.color;
        ctx.fillRect(x * scale, y * scale, scale, scale);
    }

    // Download
    const link = document.createElement('a');
    link.download = 'leonid-canvas.png';
    link.href = exportCanvas.toDataURL('image/png');
    link.click();

    setStatus('Canvas exported as PNG!');
}

// ============ STATUS ============
function updateCoordinates(pos) {
    document.getElementById('coordinates').textContent = `${pos.x}, ${pos.y}`;
}

function updateStatus() {
    const tools = {
        pencil: 'Pencil - Click to draw',
        eraser: 'Eraser - Click your pixels to erase',
        move: 'Move - Drag to scroll, double-click for info'
    };
    setStatus(tools[state.currentTool] || '');
}

function setStatus(text) {
    document.getElementById('status-text').textContent = text;
}

// ============ KEYBOARD SHORTCUTS ============
document.addEventListener('keydown', (e) => {
    // Ctrl+Z for undo
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        undoLastAction();
        return;
    }

    if (e.key === 'p' || e.key === 'P') selectTool('pencil');
    if (e.key === 'e' || e.key === 'E') selectTool('eraser');
    if (e.key === 'm' || e.key === 'M') selectTool('move');
    if (e.key === '+' || e.key === '=') zoomIn();
    if (e.key === '-') zoomOut();
    if (e.key === 'Escape') closeModal();

    // Number keys for colors
    if (e.key >= '1' && e.key <= '9') {
        const index = parseInt(e.key) - 1;
        if (index < PALETTE.length) {
            selectColor(PALETTE[index]);
        }
    }
});
