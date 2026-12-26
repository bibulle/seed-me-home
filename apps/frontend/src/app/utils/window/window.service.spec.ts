import { WindowService } from './window.service';

describe('WindowService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('should return null without url', () => {
    expect(WindowService.createWindow(null)).toBeNull();
  });

  it('should open a window with the given name and size', () => {
    const newWindow = {} as Window;
    const open = jest.spyOn(window, 'open').mockReturnValue(newWindow);

    expect(WindowService.createWindow('http://localhost/login', 'A test window', 200, 300)).toBe(newWindow);
    expect(open).toHaveBeenCalledWith('http://localhost/login', 'A test window', expect.stringContaining('width=200,height=300'));
  });
});
