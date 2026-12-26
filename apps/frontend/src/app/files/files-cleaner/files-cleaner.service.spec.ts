import { FilesCleanerService } from './files-cleaner.service';

describe('FilesCleanerService', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it.each([[undefined], ['{wrong json'], ['null']])('should use the default words if %s is saved', (saved) => {
    if (saved) {
      localStorage.setItem('cleaners', saved);
    }
    expect(new FilesCleanerService().getCleaners()).toEqual(FilesCleanerService.CLEANERS_DEFAULT);
  });

  it('should publish and save the new words', () => {
    const service = new FilesCleanerService();
    const received = [];
    service.cleanersObservable().subscribe((cleaners) => received.push(cleaners));

    service.setCleaners(' Multi, 1080p ');
    service.setCleaners('');

    expect(received).toEqual([FilesCleanerService.CLEANERS_DEFAULT, ['Multi', '1080p']]);
    expect(new FilesCleanerService().getCleaners()).toEqual(['Multi', '1080p']);
  });
});
