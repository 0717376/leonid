"""
Leonid Paint - Backend
A collaborative pixel canvas for saying goodbye to Leonid
"""

import os
import uuid
import sqlite3
from flask import Flask, request, jsonify, send_from_directory, g
from flask_socketio import SocketIO, emit

from leonid_generator import generate_leonid_pixels

# Config
CANVAS_WIDTH = 512
CANVAS_HEIGHT = 512
DATABASE_PATH = os.path.join(os.path.dirname(__file__), 'data', 'canvas.db')

app = Flask(__name__, static_folder='static')
app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY', 'leonid-paint-secret-key')
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='eventlet')

# Track connected users
connected_users = set()


# ============ DATABASE ============
def get_db():
    if 'db' not in g:
        g.db = sqlite3.connect(DATABASE_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(error):
    db = g.pop('db', None)
    if db is not None:
        db.close()


def init_db():
    """Initialize database and protected pixels"""
    os.makedirs(os.path.dirname(DATABASE_PATH), exist_ok=True)
    conn = sqlite3.connect(DATABASE_PATH)
    cursor = conn.cursor()

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS pixels (
            x INTEGER NOT NULL,
            y INTEGER NOT NULL,
            color TEXT NOT NULL,
            owner_session TEXT NOT NULL,
            is_protected INTEGER DEFAULT 0,
            PRIMARY KEY (x, y)
        )
    ''')

    # Check if LEONID pixels exist
    cursor.execute('SELECT COUNT(*) FROM pixels WHERE is_protected = 1')
    count = cursor.fetchone()[0]

    if count == 0:
        leonid_pixels = generate_leonid_pixels(CANVAS_WIDTH, CANVAS_HEIGHT)
        for px in leonid_pixels:
            cursor.execute('''
                INSERT OR REPLACE INTO pixels (x, y, color, owner_session, is_protected)
                VALUES (?, ?, ?, 'SYSTEM', 1)
            ''', (px['x'], px['y'], px['color']))
        print(f"Created {len(leonid_pixels)} protected LEONID pixels")

    conn.commit()
    conn.close()


# ============ SESSION ============
@app.before_request
def ensure_session():
    session_id = request.cookies.get('session_id')
    if not session_id:
        g.session_id = str(uuid.uuid4())
        g.new_session = True
    else:
        g.session_id = session_id
        g.new_session = False


@app.after_request
def set_session_cookie(response):
    if getattr(g, 'new_session', False):
        response.set_cookie('session_id', g.session_id,
                            max_age=60*60*24*365,
                            httponly=True,
                            samesite='Lax')
    return response


# ============ ROUTES ============
@app.route('/')
def index():
    return send_from_directory('static', 'index.html')


@app.route('/api/canvas')
def get_canvas():
    db = get_db()
    cursor = db.cursor()
    cursor.execute('SELECT x, y, color, owner_session, is_protected FROM pixels')

    pixels = []
    for row in cursor.fetchall():
        pixels.append({
            'x': row['x'],
            'y': row['y'],
            'color': row['color'],
            'is_mine': row['owner_session'] == g.session_id,
            'is_protected': bool(row['is_protected'])
        })

    return jsonify({
        'width': CANVAS_WIDTH,
        'height': CANVAS_HEIGHT,
        'pixels': pixels,
        'session_id': g.session_id
    })


# ============ SOCKETIO ============
@socketio.on('connect')
def handle_connect():
    session_id = request.cookies.get('session_id', 'unknown')
    connected_users.add(request.sid)
    emit('user:count', len(connected_users), broadcast=True)
    print(f"User connected: {session_id[:8]}... (total: {len(connected_users)})")


@socketio.on('disconnect')
def handle_disconnect():
    connected_users.discard(request.sid)
    emit('user:count', len(connected_users), broadcast=True)
    print(f"User disconnected (total: {len(connected_users)})")


@socketio.on('pixel:place')
def handle_pixel_place(data):
    session_id = request.cookies.get('session_id')
    if not session_id:
        return {'error': 'No session'}

    x, y, color = data.get('x'), data.get('y'), data.get('color')

    if x is None or y is None or not color:
        return {'error': 'Invalid data'}

    if not (0 <= x < CANVAS_WIDTH and 0 <= y < CANVAS_HEIGHT):
        return {'error': 'Out of bounds'}

    db = get_db()
    cursor = db.cursor()

    # Check if protected
    cursor.execute('SELECT is_protected FROM pixels WHERE x=? AND y=?', (x, y))
    row = cursor.fetchone()
    if row and row['is_protected']:
        return {'error': 'Protected pixel'}

    # Place pixel
    cursor.execute('''
        INSERT OR REPLACE INTO pixels (x, y, color, owner_session, is_protected)
        VALUES (?, ?, ?, ?, 0)
    ''', (x, y, color, session_id))
    db.commit()

    # Broadcast
    emit('canvas:update', {
        'action': 'place',
        'x': x,
        'y': y,
        'color': color,
        'owner_session': session_id
    }, broadcast=True)

    return {'success': True}


@socketio.on('pixel:erase')
def handle_pixel_erase(data):
    session_id = request.cookies.get('session_id')
    if not session_id:
        return {'error': 'No session'}

    x, y = data.get('x'), data.get('y')

    if x is None or y is None:
        return {'error': 'Invalid data'}

    db = get_db()
    cursor = db.cursor()

    cursor.execute('SELECT owner_session, is_protected FROM pixels WHERE x=? AND y=?', (x, y))
    row = cursor.fetchone()

    if not row:
        return {'error': 'Pixel not found'}
    if row['is_protected']:
        return {'error': 'Protected pixel'}
    if row['owner_session'] != session_id:
        return {'error': 'Not your pixel'}

    cursor.execute('DELETE FROM pixels WHERE x=? AND y=?', (x, y))
    db.commit()

    emit('canvas:update', {
        'action': 'erase',
        'x': x,
        'y': y
    }, broadcast=True)

    return {'success': True}


@socketio.on('pixels:clear-mine')
def handle_clear_mine(data):
    session_id = request.cookies.get('session_id')
    if not session_id:
        return {'error': 'No session'}

    db = get_db()
    cursor = db.cursor()

    # Get all pixels owned by this session (not protected)
    cursor.execute('''
        SELECT x, y FROM pixels
        WHERE owner_session = ? AND is_protected = 0
    ''', (session_id,))
    pixels_to_delete = cursor.fetchall()

    # Delete them
    cursor.execute('''
        DELETE FROM pixels
        WHERE owner_session = ? AND is_protected = 0
    ''', (session_id,))
    db.commit()

    # Broadcast each deletion
    for pixel in pixels_to_delete:
        emit('canvas:update', {
            'action': 'erase',
            'x': pixel['x'],
            'y': pixel['y']
        }, broadcast=True)

    return {'success': True, 'count': len(pixels_to_delete)}


# ============ STARTUP ============
init_db()

if __name__ == '__main__':
    socketio.run(app, host='0.0.0.0', port=5000, debug=True)
