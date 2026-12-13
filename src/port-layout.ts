import type { PortLayoutBlock } from "./types";

export function layoutWidth(blocks: PortLayoutBlock[]): number {
  return blocks.reduce((width, block, index) =>
    width + block.columns * 76 - 8 + (index ? 8 : 0) + (block.gap_before ?? 0) + (block.gap_after ?? 0), 16);
}

export function layoutSlots(block: PortLayoutBlock, offset: number): Array<{ index: number; row: number; column: number }> {
  return Array.from({ length: block.rows * block.columns }, (_, position) => ({
    index: offset + position,
    row: block.numbering === "row" ? Math.floor(position / block.columns) : position % block.rows,
    column: block.numbering === "row" ? position % block.columns : Math.floor(position / block.rows)
  }));
}
