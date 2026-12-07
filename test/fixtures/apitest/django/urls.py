from django.urls import path, re_path

from . import views

urlpatterns = [
    path('api/orders/', views.order_list),
    path('api/orders/<int:id>/', views.order_detail),
    re_path(r'^api/legacy/$', views.legacy_list),
]
