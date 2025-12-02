"""
Generator for protected "LEONID" text - Epic retro style!
3D effect, gradient, thick outline, deep shadow.
"""

# Chunky pixel font for letters (8x10 matrix per character) - bolder design
LETTERS = {
    'L': [
        "XX......",
        "XX......",
        "XX......",
        "XX......",
        "XX......",
        "XX......",
        "XX......",
        "XX......",
        "XXXXXXXX",
        "XXXXXXXX",
    ],
    'E': [
        "XXXXXXXX",
        "XXXXXXXX",
        "XX......",
        "XX......",
        "XXXXXX..",
        "XXXXXX..",
        "XX......",
        "XX......",
        "XXXXXXXX",
        "XXXXXXXX",
    ],
    'O': [
        "..XXXX..",
        ".XXXXXX.",
        "XX....XX",
        "XX....XX",
        "XX....XX",
        "XX....XX",
        "XX....XX",
        "XX....XX",
        ".XXXXXX.",
        "..XXXX..",
    ],
    'N': [
        "XX....XX",
        "XXX...XX",
        "XXXX..XX",
        "XXXXX.XX",
        "XX.XXXXX",
        "XX..XXXX",
        "XX...XXX",
        "XX....XX",
        "XX....XX",
        "XX....XX",
    ],
    'I': [
        "XXXXXXXX",
        "XXXXXXXX",
        "...XX...",
        "...XX...",
        "...XX...",
        "...XX...",
        "...XX...",
        "...XX...",
        "XXXXXXXX",
        "XXXXXXXX",
    ],
    'D': [
        "XXXXXX..",
        "XXXXXXX.",
        "XX...XXX",
        "XX....XX",
        "XX....XX",
        "XX....XX",
        "XX....XX",
        "XX...XXX",
        "XXXXXXX.",
        "XXXXXX..",
    ],
}

# Color gradient from gold to orange (top to bottom)
GRADIENT_COLORS = [
    '#FFF200',  # Bright yellow (top)
    '#FFE500',
    '#FFD700',  # Gold
    '#FFC800',
    '#FFAA00',  # Orange-gold
    '#FF9500',
    '#FF8C00',  # Dark orange
    '#FF7700',
    '#FF6600',
    '#FF5500',  # Deep orange (bottom)
]

# Highlight color (top edge shine)
HIGHLIGHT_COLOR = '#FFFFFF'

# Outline colors (thick border)
OUTLINE_DARK = '#000000'
OUTLINE_MID = '#4A2800'

# Shadow colors (3D depth effect)
SHADOW_COLORS = [
    '#3D1500',  # Darkest (furthest)
    '#5C2200',
    '#7A3000',
    '#994000',  # Lighter (closest to text)
]


def get_letter_pixels(letter, start_x, start_y, scale=1):
    """Get pixels for a single letter with row info for gradient"""
    if letter not in LETTERS:
        return []

    pixels = []
    bitmap = LETTERS[letter]
    total_rows = len(bitmap) * scale

    for row_idx, row in enumerate(bitmap):
        for col_idx, char in enumerate(row):
            if char == 'X':
                for sy in range(scale):
                    for sx in range(scale):
                        actual_row = row_idx * scale + sy
                        pixels.append({
                            'x': start_x + col_idx * scale + sx,
                            'y': start_y + row_idx * scale + sy,
                            'row': actual_row,
                            'total_rows': total_rows
                        })

    return pixels


def generate_leonid_pixels(canvas_width=512, canvas_height=512):
    """
    Generate epic "LEONID" text with:
    - 3D shadow effect (multiple layers)
    - Gradient fill (gold to orange)
    - Highlight on top edge
    - Thick dark outline
    """
    text = "LEONID"
    scale = 5  # Bigger letters!
    letter_width = 8 * scale
    letter_height = 10 * scale
    spacing = 2 * scale

    # Calculate total width
    total_width = len(text) * letter_width + (len(text) - 1) * spacing

    # Center position
    start_x = (canvas_width - total_width) // 2
    start_y = (canvas_height - letter_height) // 2

    # Collect main letter pixels with row info
    main_pixels = {}  # (x, y) -> row info
    current_x = start_x

    for letter in text:
        letter_pixels = get_letter_pixels(letter, current_x, start_y, scale)
        for px in letter_pixels:
            main_pixels[(px['x'], px['y'])] = {
                'row': px['row'],
                'total_rows': px['total_rows']
            }
        current_x += letter_width + spacing

    main_coords = set(main_pixels.keys())
    result = []

    # 1. Deep 3D Shadow (multiple offset layers)
    for i, shadow_color in enumerate(SHADOW_COLORS):
        offset = len(SHADOW_COLORS) - i + 3  # 7, 6, 5, 4 pixel offsets
        for (x, y) in main_coords:
            sx, sy = x + offset, y + offset
            # Don't draw shadow where main text or closer shadows will be
            is_covered = False
            for j in range(i + 1):
                check_offset = len(SHADOW_COLORS) - j + 3
                if (sx - check_offset + offset, sy - check_offset + offset) in main_coords:
                    pass  # Will be covered
            if (sx, sy) not in main_coords:
                result.append({'x': sx, 'y': sy, 'color': shadow_color})

    # 2. Thick outline (2px)
    outline_pixels = set()
    for (x, y) in main_coords:
        for dx in range(-2, 3):
            for dy in range(-2, 3):
                if dx == 0 and dy == 0:
                    continue
                nx, ny = x + dx, y + dy
                if (nx, ny) not in main_coords:
                    outline_pixels.add((nx, ny))

    # Inner outline (dark brown)
    inner_outline = set()
    for (x, y) in main_coords:
        for dx in [-1, 0, 1]:
            for dy in [-1, 0, 1]:
                if dx == 0 and dy == 0:
                    continue
                nx, ny = x + dx, y + dy
                if (nx, ny) not in main_coords:
                    inner_outline.add((nx, ny))

    # Add outer outline (black)
    for (x, y) in outline_pixels:
        if (x, y) not in inner_outline:
            result.append({'x': x, 'y': y, 'color': OUTLINE_DARK})

    # Add inner outline (brown)
    for (x, y) in inner_outline:
        result.append({'x': x, 'y': y, 'color': OUTLINE_MID})

    # 3. Main text with gradient
    for (x, y), info in main_pixels.items():
        # Calculate gradient color based on row
        row_percent = info['row'] / max(info['total_rows'] - 1, 1)
        color_idx = int(row_percent * (len(GRADIENT_COLORS) - 1))
        color_idx = min(color_idx, len(GRADIENT_COLORS) - 1)
        color = GRADIENT_COLORS[color_idx]
        result.append({'x': x, 'y': y, 'color': color})

    # 4. Highlight on top edge (shine effect)
    for (x, y), info in main_pixels.items():
        if info['row'] <= 1:  # Top 2 rows
            # Check if there's no pixel above (top edge)
            if (x, y - 1) not in main_coords:
                result.append({'x': x, 'y': y, 'color': HIGHLIGHT_COLOR})

    return result


if __name__ == '__main__':
    pixels = generate_leonid_pixels(512, 512)
    print(f"Generated {len(pixels)} pixels for LEONID")

    xs = [p['x'] for p in pixels]
    ys = [p['y'] for p in pixels]
    print(f"X range: {min(xs)} - {max(xs)}")
    print(f"Y range: {min(ys)} - {max(ys)}")

    # Count by color
    from collections import Counter
    colors = Counter(p['color'] for p in pixels)
    print(f"Colors used: {len(colors)}")
