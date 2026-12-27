export interface FilesFile {
  fullpath: string;
  path: string;
  size: number;
  downloaded: number;
  isDirectory: boolean;
  modifiedDate: Date;
  children: FilesFile[];
  downloadStarted: Date;
}

/** Progress of a file being downloaded from the seedbox */
export interface FileProgress {
  /** relative to the download directory (and to the one of the seedbox) */
  path: string;
  size: number;
  downloaded: number;
  downloadStarted: Date;
}

export interface DownloadLink {
  url: string;
}
