#import <AppKit/AppKit.h>

void lineae_fill_window(NSWindow *window) {
    NSScreen *screen = window.screen;
    if (screen && !(window.styleMask & NSWindowStyleMaskFullScreen)) {
        [window setFrame:screen.visibleFrame display:YES animate:YES];
    }
}

double lineae_macos_titlebar_height(NSView *webview) {
    NSButton *button = [webview.window standardWindowButton:NSWindowCloseButton];
    if (!button) {
        return 0;
    }
    NSRect contentFrame = [webview convertRect:webview.bounds toView:nil];
    NSRect buttonFrame = [button convertRect:button.bounds toView:nil];
    return 2 * (NSMaxY(contentFrame) - NSMidY(buttonFrame));
}
