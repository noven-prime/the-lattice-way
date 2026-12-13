/**
 * Table Output Formatter
 *
 * Formats data as ASCII tables for CLI output.
 */

/**
 * Column definition for table formatting
 */
export interface TableColumn {
  /** Column header */
  header: string;
  /** Key to extract from data objects */
  key: string;
  /** Optional width (auto-calculated if not specified) */
  width?: number;
  /** Alignment */
  align?: 'left' | 'right' | 'center';
  /** Optional value transformer */
  transform?: (value: unknown) => string;
}

/**
 * Options for table formatting
 */
export interface TableOptions {
  /** Column definitions */
  columns: TableColumn[];
  /** Show row numbers */
  showRowNumbers?: boolean;
  /** Maximum column width */
  maxColumnWidth?: number;
  /** Border style */
  border?: 'single' | 'double' | 'none';
}

/**
 * Format data as an ASCII table
 */
export function formatTable(data: Record<string, unknown>[], options: TableOptions): string {
  const { columns, showRowNumbers = false, maxColumnWidth = 50, border = 'single' } = options;

  if (data.length === 0) {
    return 'No data to display.';
  }

  // Calculate column widths
  const columnWidths = columns.map((col) => {
    const headerWidth = col.header.length;
    const maxDataWidth = Math.max(
      ...data.map((row) => {
        const value = col.transform
          ? col.transform(row[col.key])
          : String(row[col.key] ?? '');
        return value.length;
      })
    );
    const width = col.width ?? Math.min(Math.max(headerWidth, maxDataWidth), maxColumnWidth);
    return width;
  });

  // Add row number column if needed
  if (showRowNumbers) {
    columnWidths.unshift(String(data.length).length + 1);
  }

  // Border characters
  const borders = getBorderChars(border);

  // Build table
  const lines: string[] = [];

  // Top border
  if (border !== 'none') {
    lines.push(buildBorderLine(columnWidths, borders.top, borders.topMid, borders.topRight, borders.topLeft));
  }

  // Header row
  const headers = showRowNumbers ? ['#', ...columns.map((c) => c.header)] : columns.map((c) => c.header);
  lines.push(buildDataLine(headers, columnWidths, columns, borders.left, borders.mid, borders.right, showRowNumbers));

  // Header separator
  if (border !== 'none') {
    lines.push(buildBorderLine(columnWidths, borders.midMid, borders.midMid, borders.midRight, borders.midLeft));
  }

  // Data rows
  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const values = columns.map((col) => {
      const value = col.transform
        ? col.transform(row[col.key])
        : String(row[col.key] ?? '');
      return value;
    });

    if (showRowNumbers) {
      values.unshift(String(i + 1));
    }

    lines.push(buildDataLine(values, columnWidths, columns, borders.left, borders.mid, borders.right, showRowNumbers));
  }

  // Bottom border
  if (border !== 'none') {
    lines.push(buildBorderLine(columnWidths, borders.bottom, borders.bottomMid, borders.bottomRight, borders.bottomLeft));
  }

  return lines.join('\n');
}

/**
 * Get border characters for a border style
 */
function getBorderChars(style: 'single' | 'double' | 'none') {
  if (style === 'double') {
    return {
      top: '═', topMid: '╦', topLeft: '╔', topRight: '╗',
      bottom: '═', bottomMid: '╩', bottomLeft: '╚', bottomRight: '╝',
      left: '║', right: '║', mid: '║',
      midMid: '═', midLeft: '╠', midRight: '╣',
    };
  }
  // Single (default)
  return {
    top: '─', topMid: '┬', topLeft: '┌', topRight: '┐',
    bottom: '─', bottomMid: '┴', bottomLeft: '└', bottomRight: '┘',
    left: '│', right: '│', mid: '│',
    midMid: '─', midLeft: '├', midRight: '┤',
  };
}

/**
 * Build a border line
 */
function buildBorderLine(
  widths: number[],
  fill: string,
  mid: string,
  right: string,
  left: string
): string {
  const segments = widths.map((w) => fill.repeat(w + 2));
  return left + segments.join(mid) + right;
}

/**
 * Build a data line
 */
function buildDataLine(
  values: string[],
  widths: number[],
  columns: TableColumn[],
  left: string,
  mid: string,
  right: string,
  hasRowNumber: boolean
): string {
  const cells = values.map((value, i) => {
    const width = widths[i];
    const colIndex = hasRowNumber ? i - 1 : i;
    const align = colIndex >= 0 && colIndex < columns.length
      ? columns[colIndex].align ?? 'left'
      : 'left';

    const truncated = value.length > width
      ? value.slice(0, width - 3) + '...'
      : value;

    return padString(truncated, width, align);
  });

  return left + ' ' + cells.join(' ' + mid + ' ') + ' ' + right;
}

/**
 * Pad a string to a given width
 */
function padString(str: string, width: number, align: 'left' | 'right' | 'center'): string {
  const padding = width - str.length;
  if (padding <= 0) return str;

  switch (align) {
    case 'right':
      return ' '.repeat(padding) + str;
    case 'center':
      const leftPad = Math.floor(padding / 2);
      const rightPad = padding - leftPad;
      return ' '.repeat(leftPad) + str + ' '.repeat(rightPad);
    default:
      return str + ' '.repeat(padding);
  }
}

/**
 * Format a simple key-value display
 */
export function formatKeyValue(data: Record<string, unknown>, options?: { indent?: number }): string {
  const indent = ' '.repeat(options?.indent ?? 0);
  const maxKeyLength = Math.max(...Object.keys(data).map((k) => k.length));

  return Object.entries(data)
    .map(([key, value]) => {
      const paddedKey = key.padEnd(maxKeyLength);
      const formattedValue = typeof value === 'object' && value !== null
        ? JSON.stringify(value)
        : String(value ?? 'N/A');
      return `${indent}${paddedKey}  ${formattedValue}`;
    })
    .join('\n');
}
