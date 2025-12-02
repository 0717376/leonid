FROM python:3.12-slim

WORKDIR /app

# Install uv
RUN pip install uv

# Copy dependency files
COPY pyproject.toml uv.lock ./

# Install dependencies
RUN uv sync --frozen --no-dev

# Copy application code
COPY app.py leonid_generator.py ./
COPY static/ static/

# Create data directory
RUN mkdir -p /app/data

EXPOSE 5000

# Run with gunicorn and eventlet for WebSocket support
CMD ["uv", "run", "gunicorn", "--worker-class", "eventlet", "-w", "1", "-b", "0.0.0.0:5000", "app:app"]
