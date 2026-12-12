#import <AppKit/AppKit.h>

void lineae_fill_window(NSWindow *window) {
    NSScreen *screen = window.screen;
    if (screen && !(window.styleMask & NSWindowStyleMaskFullScreen)) {
        [window setFrame:screen.visibleFrame display:YES animate:YES];
    }
}

double lineae_macos_titlebar_height(NSWindow *window) {
    NSButton *button = [window standardWindowButton:NSWindowCloseButton];
    NSView *content = window.contentView;
    if (!button || !content) {
        return 0;
    }
    NSRect contentFrame = [content convertRect:content.bounds toView:nil];
    NSRect buttonFrame = [button convertRect:button.bounds toView:nil];
    return 2 * (NSMaxY(contentFrame) - NSMidY(buttonFrame));
}
