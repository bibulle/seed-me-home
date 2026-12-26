export class FileMove {
  sourcePath: string;
  sourceFullPath: string;
  targetPath: string;
  targetType: MoveType;
}

export enum MoveType {
  movies,
  series,
}

export interface FileMoveStatus {
  id: string;
  done: boolean;
}
