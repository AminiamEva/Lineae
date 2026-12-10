#import <AppKit/AppKit.h>

void lineae_fill_window(NSWindow *window) {
    NSScreen *screen = window.screen;
    if (screen && !(window.styleMask & NSWindowStyleMaskFullScreen)) {
        [window setFrame:screen.visibleFrame display:YES animate:YES];
    }
}
