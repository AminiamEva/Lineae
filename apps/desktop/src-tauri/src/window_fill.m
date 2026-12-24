#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#include <stdbool.h>

// Keep in sync with window_layout.rs. Frames here are AppKit screen points.
typedef NS_ENUM(uint32_t, LineaeWindowAction) {
    LineaeFill, LineaeLeft, LineaeRight, LineaeTop, LineaeBottom, LineaeCenter, LineaeRestore
};

static char untiledFrameKey;
static char pendingFrameKey;

static NSSize allowedSize(NSWindow *window, NSSize size) {
    NSSize min = window.minSize;
    NSSize max = window.maxSize;
    return NSMakeSize(MAX(min.width, MIN(size.width, max.width)),
                      MAX(min.height, MIN(size.height, max.height)));
}

static void animateFrame(NSWindow *window, NSRect frame, bool animateForSmoke) {
    NSValue *target = [NSValue valueWithRect:frame];
    objc_setAssociatedObject(window, &pendingFrameKey, target, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    [NSAnimationContext runAnimationGroup:^(NSAnimationContext *context) {
        // The smoke WebView observes AppKit through asynchronous IPC on shared runners.
        context.duration = animateForSmoke ? 1.0 :
            (NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion ? 0.0 : 0.25);
        // Let AppKit commit the frame and the layer-backed view updates together.
        [[window animator] setFrame:frame display:NO];
    } completionHandler:^{
        if (objc_getAssociatedObject(window, &pendingFrameKey) == target) {
            objc_setAssociatedObject(window, &pendingFrameKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        }
    }];
}

void lineae_arrange_window(NSWindow *window, LineaeWindowAction action, bool animateForSmoke) {
    NSScreen *screen = window.screen ?: NSScreen.mainScreen;
    if (!screen || (window.styleMask & NSWindowStyleMaskFullScreen)) return;

    NSValue *pending = objc_getAssociatedObject(window, &pendingFrameKey);
    NSValue *untiled = objc_getAssociatedObject(window, &untiledFrameKey);
    NSRect current = pending ? pending.rectValue : window.frame;
    NSRect area = screen.visibleFrame;
    NSRect target = area;

    switch (action) {
        case LineaeCenter: {
            NSSize size = untiled ? untiled.rectValue.size : current.size;
            target.size = allowedSize(window, NSMakeSize(MIN(size.width, area.size.width), MIN(size.height, area.size.height)));
            target.origin = NSMakePoint(NSMidX(area) - target.size.width / 2,
                                        NSMidY(area) - target.size.height / 2);
            break;
        }
        case LineaeRestore:
            if (!untiled) return;
            target = untiled.rectValue;
            break;
        case LineaeLeft:
        case LineaeRight:
            target.size.width = area.size.width / 2;
            break;
        case LineaeTop:
        case LineaeBottom:
            target.size.height = area.size.height / 2;
            break;
        case LineaeFill:
            break;
    }

    if (action == LineaeCenter || action == LineaeRestore) {
        objc_setAssociatedObject(window, &untiledFrameKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    } else {
        target.size = allowedSize(window, target.size);
        if (action == LineaeRight) target.origin.x = NSMaxX(area) - target.size.width;
        if (action == LineaeTop) target.origin.y = NSMaxY(area) - target.size.height;
        if (!untiled && !NSEqualRects(current, target)) {
            objc_setAssociatedObject(window, &untiledFrameKey, [NSValue valueWithRect:current], OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        }
    }
    if (!NSEqualRects(current, target)) animateFrame(window, target, animateForSmoke);
}

bool lineae_window_motion_pending(NSWindow *window) {
    return objc_getAssociatedObject(window, &pendingFrameKey) != nil;
}

double lineae_macos_titlebar_height(NSView *webview) {
    NSWindow *window = webview.window;
    // AppKit moves the traffic lights to a separate window in full screen.
    // Return no measurement so the bridge keeps the last windowed height.
    if (!window || (window.styleMask & NSWindowStyleMaskFullScreen)) return 0;
    [window.contentView.superview layoutSubtreeIfNeeded];
    NSButton *button = [window standardWindowButton:NSWindowCloseButton];
    if (button.window != window) return 0;
    NSRect contentFrame = [webview convertRect:webview.bounds toView:nil];
    NSRect buttonFrame = [button convertRect:button.bounds toView:nil];
    return 2 * (NSMaxY(contentFrame) - NSMidY(buttonFrame));
}
