import React, { useCallback, useMemo, useState } from 'react';
import {
  DataEditor,
  GridCellKind,
  type DrawCellCallback,
  type EditableGridCell,
  type GridCell,
  type GridColumn,
  type GridSelection,
  type Item,
  type Theme,
  CompactSelection,
} from '@glideapps/glide-data-grid';
import type { CellRange, DataObject, DisplayObject } from '../../shared/types';

interface DataGridPaneProps {
  dataStore: Record<string, DataObject>;
  displayStore: Record<string, DisplayObject>;
  onSelectRange: (range: CellRange | null) => void;
  onEditCell: (id: string, rawValue: string) => void;
}

function colToLetter(col: number): string {
  let temp = col;
  let letter = '';
  while (temp >= 0) {
    letter = String.fromCharCode((temp % 26) + 65) + letter;
    temp = Math.floor(temp / 26) - 1;
  }
  return letter;
}

function evaluateStyleRule(
  ruleExpr: string | undefined,
  dataObj: DataObject | undefined
): { bgColor?: string; textColor?: string } | null {
  if (!ruleExpr || !dataObj) return null;
  try {
    const fn = new Function('val', 'schema', 'cell', `return (${ruleExpr});`);
    return fn(dataObj.value, dataObj.schema, dataObj) ?? null;
  } catch {
    return null;
  }
}

export const DataGridPane: React.FC<DataGridPaneProps> = ({
  dataStore,
  displayStore,
  onSelectRange,
  onEditCell,
}) => {
  const [selection, setSelection] = useState<GridSelection>({
    columns: CompactSelection.empty(),
    rows: CompactSelection.empty(),
  });

  const columns: GridColumn[] = useMemo(() => {
    return Array.from({ length: 26 }, (_, i) => ({
      title: colToLetter(i),
      id: String(i),
      width: 120,
    }));
  }, []);

  const getCellContent = useCallback(
    ([col, row]: Item): GridCell => {
      const id = `${col}:${row}`;
      const dataObj = dataStore[id];
      const dispObj = displayStore[id];

      const dynamicStyle = evaluateStyleRule(dispObj?.styleRule, dataObj);

      const finalBgColor = dynamicStyle?.bgColor ?? dispObj?.bgColor;
      const finalTextColor = dynamicStyle?.textColor ?? dispObj?.textColor;

      // undefined のキーを含めないよう明示的に構築（parseToRgba クラッシュ防止）
      const overrideObj: Partial<Theme> = {};
      if (typeof finalBgColor === 'string' && finalBgColor.length > 0) {
        overrideObj.bgCell = finalBgColor;
      }
      if (typeof finalTextColor === 'string' && finalTextColor.length > 0) {
        overrideObj.textDark = finalTextColor;
      }
      const themeOverride = Object.keys(overrideObj).length > 0 ? overrideObj : undefined;

      if (!dataObj) {
        return {
          kind: GridCellKind.Text,
          allowOverlay: true,
          data: '',
          displayData: '',
          ...(themeOverride ? { themeOverride } : {}),
        };
      }

      const rawStr =
        dataObj.value === null || dataObj.value === undefined ? '' : String(dataObj.value);
      const formattedStr =
        dataObj.schema.unit && typeof dataObj.value === 'number'
          ? `${dataObj.value.toLocaleString()} ${dataObj.schema.unit}`
          : rawStr;

      if (dataObj.schema.type === 'number' && typeof dataObj.value === 'number') {
        return {
          kind: GridCellKind.Number,
          allowOverlay: true,
          data: dataObj.value,
          displayData: formattedStr,
          ...(themeOverride ? { themeOverride } : {}),
        };
      }

      return {
        kind: GridCellKind.Text,
        allowOverlay: true,
        data: rawStr,
        displayData: formattedStr,
        ...(themeOverride ? { themeOverride } : {}),
      };
    },
    [dataStore, displayStore]
  );

  // 【リアクティブセルの明示的な視覚化】
  const drawCell: DrawCellCallback = useCallback(
    (args, drawContent) => {
      drawContent();
      const col = args.col;
      const row = args.row;
      const id = `${col}:${row}`;
      const dataObj = dataStore[id];

      if (dataObj?.reactiveMacro) {
        const { ctx, rect } = args;
        ctx.save();

        ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2);

        const size = 9;
        ctx.fillStyle = '#0ea5e9';
        ctx.beginPath();
        ctx.moveTo(rect.x + rect.width - size, rect.y);
        ctx.lineTo(rect.x + rect.width, rect.y);
        ctx.lineTo(rect.x + rect.width, rect.y + size);
        ctx.closePath();
        ctx.fill();

        ctx.restore();
      }
    },
    [dataStore]
  );

  const handleSelectionChange = useCallback(
    (newSel: GridSelection) => {
      setSelection(newSel);
      if (newSel.current) {
        const { x, y, width, height } = newSel.current.range;
        onSelectRange({
          start: { col: x, row: y },
          end: { col: x + width - 1, row: y + height - 1 },
        });
      } else {
        onSelectRange(null);
      }
    },
    [onSelectRange]
  );

  const handleCellEdited = useCallback(
    ([col, row]: Item, newValue: EditableGridCell) => {
      const id = `${col}:${row}`;
      const rawStr =
        newValue.kind === GridCellKind.Number
          ? String(newValue.data ?? '')
          : newValue.kind === GridCellKind.Text
          ? newValue.data
          : '';
      onEditCell(id, rawStr);
    },
    [onEditCell]
  );

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <DataEditor
        getCellContent={getCellContent}
        drawCell={drawCell}
        columns={columns}
        rows={100}
        rowMarkers="number"
        gridSelection={selection}
        onGridSelectionChange={handleSelectionChange}
        onCellEdited={handleCellEdited}
        width="100%"
        height="100%"
      />
    </div>
  );
};